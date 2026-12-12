import { describe, expect, it, vi } from 'vitest'
import { UpstreamError, backoffDelay, createDigitrafficClient, parseRetryAfter } from '../../worker/providers/digitraffic/client'

const setup = (responses: Array<Response | Error | (() => Promise<Response>)>) => {
  const sleeps: number[] = []
  const fetch = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => {
    const next = responses.shift()
    if (!next) throw new Error('no more responses')
    if (next instanceof Error) throw next
    return typeof next === 'function' ? next() : next
  })
  const client = createDigitrafficClient({
    baseUrl: 'https://dt.test/api/v1/',
    user: 'finlive/test',
    fetch: fetch as unknown as typeof globalThis.fetch,
    maxRetries: 2,
    baseDelayMs: 100,
    maxDelayMs: 1000,
    random: () => 0.5,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  })
  return { client, fetch, sleeps }
}

describe('Digitraffic client', () => {
  it('sends the identification and gzip headers and builds the URL', async () => {
    const { client, fetch } = setup([Response.json([1])])
    await expect(client.getJson('/live-trains', { query: { a: 1, skip: undefined } })).resolves.toEqual([1])
    const [url, init] = fetch.mock.calls[0]!
    expect(String(url)).toBe('https://dt.test/api/v1/live-trains?a=1')
    expect(init!.headers).toMatchObject({ 'Digitraffic-User': 'finlive/test', 'Accept-Encoding': 'gzip', Accept: 'application/json' })
  })

  it('retries transient 5xx with exponential backoff and jitter', async () => {
    const { client, fetch, sleeps } = setup([new Response('', { status: 503 }), new Response('', { status: 502 }), Response.json({ ok: 1 })])
    await expect(client.getJson('/x')).resolves.toEqual({ ok: 1 })
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(sleeps).toEqual([50, 100]) // 0.5 × 100·2⁰, 0.5 × 100·2¹
  })

  it('honours Retry-After on 429', async () => {
    const { client, sleeps } = setup([new Response('', { status: 429, headers: { 'Retry-After': '2' } }), Response.json([])])
    await client.getJson('/x')
    expect(sleeps).toEqual([2000])
  })

  it('does not wait for a Retry-After beyond the cap', async () => {
    const { client, fetch } = setup([new Response('', { status: 503, headers: { 'Retry-After': '120' } })])
    await expect(client.getJson('/x')).rejects.toMatchObject({ kind: 'http', status: 503 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('never retries permanent client errors', async () => {
    const { client, fetch } = setup([new Response('', { status: 404 })])
    const err = await client.getJson('/x').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(UpstreamError)
    expect(err).toMatchObject({ kind: 'http', status: 404, retryable: false })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('gives up after maxRetries with a typed error', async () => {
    const { client, fetch } = setup([new TypeError('boom'), new TypeError('boom'), new TypeError('boom')])
    await expect(client.getJson('/x')).rejects.toMatchObject({ kind: 'network', attempts: 3 })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('reports invalid JSON without retrying', async () => {
    const { client, fetch } = setup([new Response('<html>', { status: 200 })])
    await expect(client.getJson('/x')).rejects.toMatchObject({ kind: 'invalid_response' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('times out slow responses', async () => {
    const client = createDigitrafficClient({
      baseUrl: 'https://dt.test',
      user: 't',
      timeoutMs: 20,
      maxRetries: 0,
      fetch: ((_u: unknown, init?: RequestInit) =>
        new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))) as typeof fetch,
    })
    await expect(client.getJson('/x')).rejects.toMatchObject({ kind: 'timeout', retryable: true })
  })

  it('honours a caller AbortSignal and does not retry', async () => {
    const controller = new AbortController()
    const fetch = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    )
    const client = createDigitrafficClient({ baseUrl: 'https://dt.test', user: 't', fetch: fetch as unknown as typeof globalThis.fetch })
    const p = client.getJson('/x', { signal: controller.signal })
    controller.abort()
    await expect(p).rejects.toMatchObject({ kind: 'aborted' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('helpers', () => {
  it('parses Retry-After seconds and HTTP dates', () => {
    expect(parseRetryAfter('3')).toBe(3000)
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4_000)).toBe(6000)
    expect(parseRetryAfter('soon')).toBeNull()
    expect(parseRetryAfter(null)).toBeNull()
  })

  it('caps backoff at maxDelay', () => {
    expect(backoffDelay(10, 100, 1000, () => 1)).toBe(1000)
    expect(backoffDelay(0, 100, 1000, () => 0)).toBe(0)
  })
})

describe('overall deadline, POST and observation', () => {
  /** A clock that only moves when the client sleeps, like a request that waits on retries. */
  const clocked = (responses: Response[], opts: { deadlineMs: number; maxRetries?: number }) => {
    let t = 0
    const events: unknown[] = []
    const fetch = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => responses.shift() ?? new Response('', { status: 503 }))
    const client = createDigitrafficClient({
      baseUrl: 'https://dt.test/api/v1',
      user: 'finlive/test',
      fetch: fetch as unknown as typeof globalThis.fetch,
      maxRetries: opts.maxRetries ?? 5,
      deadlineMs: opts.deadlineMs,
      maxRetryAfterMs: 60_000,
      random: () => 1,
      now: () => t,
      sleep: async (ms) => {
        t += ms
      },
      observe: (e) => events.push(e),
    })
    return { client, fetch, events, elapsed: () => t }
  }

  it('stops retrying when the next wait would not leave time for another attempt', async () => {
    // Retry-After 4 s each time; a 10 s budget allows two waits (8 s) but not a third.
    const r429 = () => new Response('', { status: 429, headers: { 'Retry-After': '4' } })
    const { client, fetch, elapsed } = clocked([r429(), r429(), r429(), r429()], { deadlineMs: 10_000 })
    await expect(client.getJson('/x')).rejects.toMatchObject({ kind: 'http', status: 429 })
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(elapsed()).toBeLessThanOrEqual(10_000)
  })

  it('caps each attempt timeout at the remaining budget', async () => {
    let seen = 0
    const fetch = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(
      (_u, init) =>
        new Promise((_, reject) => {
          const started = Date.now()
          init!.signal!.addEventListener('abort', () => {
            seen = Date.now() - started
            reject(init!.signal!.reason)
          })
        }),
    )
    const client = createDigitrafficClient({ baseUrl: 'https://dt.test', user: 'u', fetch: fetch as unknown as typeof globalThis.fetch, timeoutMs: 5_000, deadlineMs: 120, maxRetries: 0 })
    await expect(client.getJson('/x')).rejects.toMatchObject({ kind: 'timeout' })
    expect(seen).toBeLessThan(1_000)
  })

  it('POSTs JSON to a path on the provider origin with the same headers', async () => {
    const { client, fetch } = clocked([Response.json({ data: {} })], { deadlineMs: 10_000 })
    await client.postJson('/api/v2/graphql/graphql', { query: '{ x }' })
    const [url, init] = fetch.mock.calls[0]!
    expect(String(url)).toBe('https://dt.test/api/v2/graphql/graphql')
    expect(init).toMatchObject({ method: 'POST', body: '{"query":"{ x }"}' })
    expect(init!.headers).toMatchObject({ 'Content-Type': 'application/json', 'Digitraffic-User': 'finlive/test', 'Accept-Encoding': 'gzip' })
  })

  it('reports every attempt to the observer', async () => {
    const { client, events } = clocked([new Response('', { status: 502 }), Response.json([])], { deadlineMs: 10_000 })
    await client.getJson('/live-trains', { query: { a: 1 } })
    expect(events).toEqual([
      expect.objectContaining({ method: 'GET', path: '/api/v1/live-trains?a=1', attempt: 1, status: 502, error: 'http' }),
      expect.objectContaining({ attempt: 2, status: 200, error: null }),
    ])
  })
})
