/**
 * Reusable GraphQL client (used for Digitransit; provider-neutral).
 *
 * - transport: the shared HTTP core (timeouts, deadline, bounded retries with
 *   backoff + jitter, Retry-After on 429/503)
 * - HTTP errors: 401/403 (bad or missing key) are permanent and not retried
 * - GraphQL errors: `errors` with no `data` → UpstreamError kind `graphql`
 * - partial responses: `data` with `errors` → returned with `partial: true`
 *   and the messages, so callers can serve what is there and say so
 * - every response is validated with the caller's Zod schema
 * - API keys are request headers only: never logged (the observer sees
 *   method, path, status and timing only)
 */
import type { z } from 'zod'
import { UpstreamError, createHttpClient, type HttpClientOptions, type RetryPolicy, type UpstreamEvent } from '../http'

export interface GraphQLClientOptions extends RetryPolicy {
  url: string
  provider: string
  headers?: Record<string, string>
  observe?: (event: UpstreamEvent) => void
  now?: () => number
  fetch?: typeof fetch
  sleep?: HttpClientOptions['sleep']
  random?: () => number
}

export interface GraphQLResult<T> {
  data: T
  partial: boolean
  /** Messages of a partial response's errors. */
  errors: string[]
}

export interface GraphQLClient {
  query<T>(document: string, variables: Record<string, unknown>, schema: z.ZodType<T>, signal?: AbortSignal): Promise<GraphQLResult<T>>
}

interface Envelope {
  data?: unknown
  errors?: Array<{ message?: unknown }>
}

export function createGraphQLClient(options: GraphQLClientOptions): GraphQLClient {
  const { url, provider, headers, ...rest } = options
  const http = createHttpClient({ ...rest, provider, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers } })
  return {
    async query(document, variables, schema, signal) {
      const body = (await http.json({ url, method: 'POST', body: JSON.stringify({ query: document, variables }), signal })) as Envelope
      const errors = Array.isArray(body?.errors) ? body.errors.map((e) => String(e?.message ?? 'GraphQL error')) : []
      const hasData = body !== null && typeof body === 'object' && body.data !== null && body.data !== undefined
      if (!hasData) {
        throw new UpstreamError({
          kind: errors.length ? 'graphql' : 'invalid_response',
          message: errors.length ? `${provider} GraphQL error: ${errors[0]}` : `${provider} returned no data`,
          url,
          retryable: false,
          provider,
        })
      }
      const parsed = schema.safeParse(body.data)
      if (!parsed.success) {
        throw new UpstreamError({ kind: 'invalid_response', message: `${provider} response did not match the expected shape`, url, retryable: false, provider, cause: parsed.error })
      }
      return { data: parsed.data, partial: errors.length > 0, errors }
    },
  }
}
