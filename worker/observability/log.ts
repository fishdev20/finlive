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
}

/** Per-request collector, filled by the cache and the HTTP client. */
export interface RequestTrace {
  cache: CacheEvent[]
  upstream: UpstreamEvent[]
}

export const newTrace = (): RequestTrace => ({ cache: [], upstream: [] })

export interface RequestLogEntry {
  level: 'info' | 'warn' | 'error'
  msg: 'request'
  requestId: string
  method: string
  path: string
  status: number
  representation: 'html' | 'markdown' | 'json' | 'geojson' | 'text' | null
  durationMs: number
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
