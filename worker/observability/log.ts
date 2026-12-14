/**
 * One structured log line per request (Workers Logs / `wrangler tail` ingest
 * console output as JSON). No external monitoring dependency.
 *
 * Note: in the Workers runtime Date.now() only advances across I/O, so
 * durations measure time spent waiting on the network, not CPU time.
 */
import type { UpstreamEvent } from '../providers/http'

export interface CacheEvent {
  key: string
  /** hit: fresh entry · miss: refreshed from the provider · coalesced: joined an in-flight refresh · stale: refresh failed, older entry served · error: no data */
  result: 'hit' | 'miss' | 'coalesced' | 'stale' | 'error'
  ageSeconds?: number
  /** Records the provider sent that failed validation, when the snapshot counts them. */
  rejected?: number
  /** The provider answered with data and errors together (GraphQL). */
  partial?: true
}

/** What a resource document contained. */
export interface ResponseFacts {
  /** Decoded body size, before any compression on the way to the client. */
  bytes: number
  records: number
  /** A source the document needed failed, or a provider answered only in part. */
  partial: boolean
  /** At least one source was served past its TTL because refreshing it failed. */
  stale: boolean
}

/** Per-request collector, filled by the cache and the HTTP client. */
export interface RequestTrace {
  cache: CacheEvent[]
  upstream: UpstreamEvent[]
  /** Set when the response is a resource document; null for the app shell, errors and discovery documents. */
  document: ResponseFacts | null
}

export const newTrace = (): RequestTrace => ({ cache: [], upstream: [], document: null })

/** Invalid records in the snapshots this request used, each snapshot counted once. */
export const invalidRecords = (cache: CacheEvent[]) => [...new Map(cache.map((e) => [e.key, e.rejected ?? 0])).values()].reduce((a, b) => a + b, 0)

export interface RequestLogEntry {
  level: 'info' | 'warn' | 'error'
  msg: 'request'
  requestId: string
  method: string
  path: string
  status: number
  representation: 'html' | 'markdown' | 'json' | 'geojson' | 'text' | null
  durationMs: number
  /** Decoded body size of the response. */
  bytes: number
  /** Null when the response is not a resource document. */
  records: number | null
  partial: boolean | null
  stale: boolean | null
  invalidRecords: number
  cache: CacheEvent[]
  upstream: UpstreamEvent[]
}

export const consoleLog = (entry: RequestLogEntry) => console.log(JSON.stringify(entry))

export function representationOf(contentType: string | null): RequestLogEntry['representation'] {
  if (!contentType) return null
  if (contentType.startsWith('text/html')) return 'html'
  if (contentType.startsWith('text/markdown')) return 'markdown'
  if (contentType.startsWith('application/geo+json')) return 'geojson'
  if (contentType.startsWith('application/json')) return 'json'
  return 'text'
}
