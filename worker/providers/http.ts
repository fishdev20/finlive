/**
 * Provider-neutral HTTP core on native fetch, shared by every upstream adapter
 * (Digitraffic REST/GraphQL, HSL GTFS Realtime, Digitransit GraphQL).
 *
 * - per-attempt timeout; the caller's AbortSignal is honoured
 * - retries transient failures (network, timeout, 408/425/429/5xx) with
 *   exponential backoff + full jitter, honouring Retry-After
 * - bounded attempts, and every attempt and wait fits inside one overall
 *   deadline per call, so a request never outlives its budget
 * - never retries permanent client errors (other 4xx)
 * - bodies are read as JSON or as bytes (protobuf)
 * - one observer event per attempt, for request logging (no bodies, no secrets)
 */

export type UpstreamErrorKind = 'timeout' | 'network' | 'http' | 'invalid_response' | 'graphql' | 'aborted'

export class UpstreamError extends Error {
  readonly kind: UpstreamErrorKind
  readonly status: number | null
  readonly url: string
  readonly retryable: boolean
  readonly attempts: number
  /** Parsed Retry-After header, when the provider sent one. */
  readonly retryAfterMs: number | null
  /** Display name of the provider, e.g. "HSL". */
  readonly provider: string

  constructor(init: {
    kind: UpstreamErrorKind
    message: string
    url: string
    status?: number | null
    retryable: boolean
    attempts?: number
    retryAfterMs?: number | null
    provider?: string
    cause?: unknown
  }) {
    super(init.message, { cause: init.cause })
    this.name = 'UpstreamError'
    this.kind = init.kind
    this.status = init.status ?? null
    this.url = init.url
    this.retryable = init.retryable
    this.attempts = init.attempts ?? 1
    this.retryAfterMs = init.retryAfterMs ?? null
    this.provider = init.provider ?? 'provider'
  }
}

export interface UpstreamEvent {
  /** Provider display name. */
  provider?: string
  method: 'GET' | 'POST'
  /** Path and query on the provider host (never headers or bodies). */
  path: string
  attempt: number
  status: number | null
  ms: number
  error: UpstreamErrorKind | null
  /** Response body size in bytes, when read. */
  bytes?: number
}

export interface RetryPolicy {
  timeoutMs?: number
  /** Retries after the first attempt. */
  maxRetries?: number
  baseDelayMs?: number
  maxDelayMs?: number
  /** Retry-After values above this are not waited for; the error is surfaced instead. */
  maxRetryAfterMs?: number
  /** Overall budget for one call: attempts, backoff and Retry-After waits together. */
  deadlineMs?: number
}

export interface HttpClientOptions extends RetryPolicy {
  /** Display name used in error messages and logs. */
  provider: string
  /** Headers sent on every request (identification, API keys). Never logged. */
  headers?: Record<string, string>
  observe?: (event: UpstreamEvent) => void
  now?: () => number
  fetch?: typeof fetch
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  random?: () => number
}

export type BodyKind = 'json' | 'bytes'

export interface HttpRequest {
  url: string
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  signal?: AbortSignal
}

export interface HttpClient {
  json(req: HttpRequest): Promise<unknown>
  bytes(req: HttpRequest): Promise<Uint8Array>
}

/** Smallest per-attempt timeout worth starting a retry with. */
export const MIN_ATTEMPT_MS = 250

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])

const defaultSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const t = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t)
        reject(signal.reason)
      },
      { once: true },
    )
  })

/** Parses Retry-After (delta-seconds or HTTP-date) into milliseconds. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000
  const date = Date.parse(trimmed)
  if (Number.isNaN(date)) return null
  return Math.max(0, date - now)
}

export function backoffDelay(attempt: number, base: number, max: number, random: () => number) {
  // Full jitter: uniform in [0, min(max, base * 2^attempt)].
  return Math.round(random() * Math.min(max, base * 2 ** attempt))
}

export function createHttpClient(options: HttpClientOptions): HttpClient {
  const {
    provider,
    timeoutMs = 8000,
    maxRetries = 2,
    baseDelayMs = 300,
    maxDelayMs = 3000,
    maxRetryAfterMs = 5000,
    deadlineMs = 10_000,
    random = Math.random,
    now = Date.now,
    observe,
  } = options
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init))
  const sleep = options.sleep ?? defaultSleep

  async function attempt(req: HttpRequest, kind: BodyKind, n: number, budgetMs: number): Promise<unknown> {
    const { url, signal } = req
    const method = req.method ?? 'GET'
    const limit = Math.min(timeoutMs, budgetMs)
    const timeout = AbortSignal.timeout(limit)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    const t0 = now()
    const u = new URL(url)
    const report = (status: number | null, error: UpstreamErrorKind | null, bytes?: number) =>
      observe?.({ provider, method, path: u.pathname + u.search, attempt: n, status, ms: now() - t0, error, ...(bytes !== undefined ? { bytes } : {}) })
    const fail = (init: Omit<ConstructorParameters<typeof UpstreamError>[0], 'url' | 'attempts' | 'provider'>) =>
      new UpstreamError({ ...init, url, attempts: n, provider })
    let res: Response
    try {
      // Race the abort signal too, so the timeout holds even if a fetch implementation ignores the signal.
      const aborted = new Promise<never>((_, reject) =>
        combined.addEventListener('abort', () => reject(combined.reason), { once: true }),
      )
      res = await Promise.race([
        doFetch(url, {
          method,
          body: req.body,
          headers: { ...options.headers, ...req.headers },
          signal: combined,
        }),
        aborted,
      ])
    } catch (cause) {
      if (signal?.aborted) {
        report(null, 'aborted')
        throw fail({ kind: 'aborted', message: 'Request aborted', retryable: false, cause })
      }
      if (timeout.aborted) {
        report(null, 'timeout')
        throw fail({ kind: 'timeout', message: `${provider} did not respond within ${limit} ms`, retryable: true, cause })
      }
      report(null, 'network')
      throw fail({ kind: 'network', message: `Could not reach ${provider}`, retryable: true, cause })
    }

    if (!res.ok) {
      // Drain the body so the connection can be reused.
      await res.body?.cancel().catch(() => {})
      report(res.status, 'http')
      throw fail({
        kind: 'http',
        message: `${provider} responded ${res.status}`,
        status: res.status,
        retryable: RETRYABLE_STATUS.has(res.status),
        retryAfterMs: parseRetryAfter(res.headers.get('Retry-After')),
      })
    }

    if (kind === 'bytes') {
      try {
        const buf = new Uint8Array(await res.arrayBuffer())
        report(res.status, null, buf.byteLength)
        return buf
      } catch (cause) {
        report(res.status, 'network')
        throw fail({ kind: 'network', message: `${provider} response body could not be read`, status: res.status, retryable: true, cause })
      }
    }
    try {
      const text = await res.text()
      const body = JSON.parse(text) as unknown
      report(res.status, null, text.length)
      return body
    } catch (cause) {
      report(res.status, 'invalid_response')
      throw fail({ kind: 'invalid_response', message: `${provider} returned a body that is not valid JSON`, status: res.status, retryable: false, cause })
    }
  }

  async function request(req: HttpRequest, kind: BodyKind) {
    const start = now()
    const remaining = () => deadlineMs - (now() - start)
    for (let n = 1; ; n++) {
      try {
        return await attempt(req, kind, n, remaining())
      } catch (error) {
        if (!(error instanceof UpstreamError) || !error.retryable || n > maxRetries) throw error
        const retryAfter = error.retryAfterMs
        if (retryAfter !== null && retryAfter > maxRetryAfterMs) throw error
        const wait = retryAfter ?? backoffDelay(n - 1, baseDelayMs, maxDelayMs, random)
        // Out of budget: surface the last error rather than start an attempt that cannot finish.
        if (remaining() - wait < MIN_ATTEMPT_MS) throw error
        try {
          await sleep(wait, req.signal)
        } catch (cause) {
          throw new UpstreamError({ kind: 'aborted', message: 'Request aborted', url: req.url, retryable: false, attempts: n, provider, cause })
        }
      }
    }
  }

  return {
    json: (req) => request(req, 'json'),
    bytes: (req) => request(req, 'bytes') as Promise<Uint8Array>,
  }
}
