/**
 * Digitraffic HTTP client: the shared retry/deadline core (../http.ts) plus
 * Digitraffic's requirements — the Digitraffic-User identification header and
 * gzip (Digitraffic answers 406 without Accept-Encoding: gzip; the runtime
 * decompresses transparently).
 */
import { createHttpClient, type HttpClientOptions, type RetryPolicy, type UpstreamEvent } from '../http'

export { UpstreamError, backoffDelay, parseRetryAfter, type UpstreamErrorKind, type UpstreamEvent } from '../http'

export interface DigitrafficClientOptions extends RetryPolicy {
  baseUrl: string
  user: string
  observe?: (event: UpstreamEvent) => void
  now?: () => number
  fetch?: typeof fetch
  sleep?: HttpClientOptions['sleep']
  random?: () => number
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>
  signal?: AbortSignal
}

export interface DigitrafficClient {
  getJson(path: string, options?: RequestOptions): Promise<unknown>
  /** POST a JSON body to a path on the provider origin (e.g. the GraphQL endpoint). */
  postJson(originPath: string, body: unknown, options?: Pick<RequestOptions, 'signal'>): Promise<unknown>
  readonly baseUrl: string
}

export function createDigitrafficClient(options: DigitrafficClientOptions): DigitrafficClient {
  const { baseUrl, user, ...rest } = options
  const http = createHttpClient({
    ...rest,
    provider: 'Digitraffic',
    headers: { Accept: 'application/json', 'Accept-Encoding': 'gzip', 'Digitraffic-User': user },
  })
  const root = baseUrl.replace(/\/+$/, '')
  const origin = new URL(root).origin

  return {
    baseUrl: root,
    getJson(path, { query, signal } = {}) {
      const url = new URL(root + (path.startsWith('/') ? path : `/${path}`))
      for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v))
      return http.json({ url: url.toString(), signal })
    },
    postJson(originPath, body, { signal } = {}) {
      return http.json({ url: origin + originPath, method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, signal })
    },
  }
}
