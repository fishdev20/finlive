/**
 * Agent Inspector request logic. Makes real same-origin requests to the
 * negotiated public resources — never an open proxy.
 */
import { appliedFilters, followUpRequests } from './response'

export const REPRESENTATIONS = {
  html: { label: 'HTML', accept: 'text/html' },
  markdown: { label: 'Markdown', accept: 'text/markdown' },
  json: { label: 'JSON', accept: 'application/json' },
} as const
export type Rep = keyof typeof REPRESENTATIONS
export const REP_KEYS = Object.keys(REPRESENTATIONS) as Rep[]

/** Only these path shapes may be requested from the inspector. */
const QUERY = '(\\?[\\w=,.%&+:-]*)?'
/** An encoded provider id: letters, digits and percent-escapes only (the colon and slash arrive encoded). */
const ID = '[A-Za-z0-9_.%-]{1,60}'
const ALLOWED: RegExp[] = [
  /^\/$/,
  /^\/network$/,
  /^\/docs$/,
  // Phase 2
  new RegExp(`^/transport${QUERY}$`),
  new RegExp(`^/transport/(buses|trams|metro|ferries)${QUERY}$`),
  new RegExp(`^/transport/vehicles/${ID}$`),
  new RegExp(`^/routes${QUERY}$`),
  new RegExp(`^/routes/${ID}$`),
  new RegExp(`^/stops/${ID}(\\?limit=\\d{1,2})?$`),
  new RegExp(`^/disruptions${QUERY}$`),
  /^\/transport\/trains(\?[\w=,.%&+:-]*)?$/,
  /^\/transport\/trains\/\d{4}-\d{2}-\d{2}\/\d{1,6}$/,
  /^\/stations\/[A-Za-z0-9ÅÄÖåäö_%]{1,20}(\?limit=\d{1,2})?$/,
]

export function isAllowedPath(path: string) {
  if (!path.startsWith('/') || path.startsWith('//')) return false
  return ALLOWED.some((r) => r.test(path))
}

export interface InspectResult {
  rep: Rep
  url: string
  method: 'GET'
  accept: string
  status: number
  statusText: string
  contentType: string | null
  vary: string | null
  freshness: string | null
  records: number | null
  /** Every response header the browser exposes to scripts, sorted by name. */
  headers: [string, string][]
  /** Filters the server says it applied; null when the representation does not carry them (HTML, errors). */
  filters: [string, string][] | null
  durationMs: number
  /** Decoded body size (UTF-8 bytes). */
  bytes: number
  /** Compressed bytes on the wire, from Resource Timing, when the browser exposes it. */
  transferBytes: number | null
  body: string
  /** Rough estimate (chars ÷ 4). Not a tokenizer result. */
  estimatedTokens: number
}

export async function inspect(path: string, rep: Rep, signal?: AbortSignal): Promise<InspectResult> {
  if (!isAllowedPath(path)) throw new Error('This path is not an inspectable public resource.')
  const url = new URL(path, window.location.origin)
  const accept = REPRESENTATIONS[rep].accept
  const t0 = performance.now()
  const res = await fetch(url, { headers: { Accept: accept }, cache: 'no-store', signal, credentials: 'omit' })
  const body = await res.text()
  const durationMs = performance.now() - t0
  const entries = performance.getEntriesByName(url.href, 'resource') as PerformanceResourceTiming[]
  const entry = entries.at(-1)
  const records = res.headers.get('X-Resource-Records')
  return {
    rep,
    url: url.pathname + url.search,
    method: 'GET',
    accept,
    status: res.status,
    statusText: res.statusText,
    contentType: res.headers.get('Content-Type'),
    vary: res.headers.get('Vary'),
    freshness: res.headers.get('X-Data-Freshness'),
    records: records === null ? null : Number(records),
    headers: [...res.headers].sort(([a], [b]) => a.localeCompare(b)),
    filters: res.ok ? appliedFilters(rep, body) : null,
    durationMs,
    bytes: new TextEncoder().encode(body).length,
    transferBytes: entry && entry.encodedBodySize > 0 ? entry.encodedBodySize : null,
    body,
    estimatedTokens: Math.ceil(body.length / 4),
  }
}

/** API calls the React app makes to render a given page (its data cost, excluding map tiles). */
export function humanDataRequests(path: string): string[] {
  const [p] = path.split('?')
  if (p === '/') return ['/api/network']
  if (p === '/network') return ['/api/network', '/api/trains?limit=500', '/api/sources']
  if (p === '/transport/trains') return ['/api/trains?limit=500', '/api/network', '/api/stations?limit=1000&passenger=true']
  let m = /^\/transport\/trains\/([\d-]+)\/(\d+)$/.exec(p!)
  if (m) return [`/api/trains/${m[1]}/${m[2]}`]
  m = /^\/stations\/([^/]+)$/.exec(p!)
  if (m) return [`/api/stations/${m[1]!.toUpperCase()}/departures`]
  // Phase 2 pages (the explorer requests every vehicle for its map).
  const q = path.includes('?') ? path.slice(path.indexOf('?') + 1) : ''
  const preset = /^\/transport\/(buses|trams|metro|ferries)$/.exec(p!)
  const presetMode = preset ? { buses: 'bus', trams: 'tram', metro: 'metro', ferries: 'ferry' }[preset[1] as 'buses'] : null
  if (p === '/transport' || presetMode) {
    const params = new URLSearchParams(q)
    if (presetMode) params.set('mode', presetMode)
    params.set('limit', '2000')
    const mode = params.get('mode')
    return [`/api/vehicles?${params}`, `/api/disruptions${mode ? `?mode=${encodeURIComponent(mode)}` : ''}`]
  }
  m = /^\/transport\/vehicles\/([^/]+)$/.exec(p!)
  if (m) return [`/api/vehicles/${m[1]}`]
  if (p === '/routes') return ['/api/routes?limit=500']
  m = /^\/routes\/([^/]+)$/.exec(p!)
  if (m) return [`/api/routes/${m[1]}`, `/api/vehicles?limit=500&route=${m[1]}`, `/api/stops?limit=1000&route=${m[1]}`]
  m = /^\/stops\/([^/]+)$/.exec(p!)
  if (m) return [`/api/stops/${m[1]}/departures?limit=20`]
  if (p === '/disruptions') return [`/api/disruptions${q ? `?${q}` : ''}`]
  return []
}

export interface HumanPathCost {
  htmlBytes: number
  assets: { count: number; bytes: number; transferBytes: number }
  api: { url: string; bytes: number }[]
  apiBytes: number
  totalBytes: number
}

/**
 * Bytes a browser downloads to show the same information as a human:
 * HTML shell + JS/CSS (measured from this tab's Resource Timing) + the API
 * requests the page makes. Map tiles and fonts are excluded and stated as such.
 */
export async function measureHumanPath(path: string, htmlBytes: number): Promise<HumanPathCost> {
  const sameOrigin = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(
    (e) => new URL(e.name).origin === window.location.origin && (e.initiatorType === 'script' || e.initiatorType === 'link' || e.initiatorType === 'css' || /\.(m?js|css)(\?|$)/.test(e.name)),
  )
  const unique = new Map<string, PerformanceResourceTiming>()
  for (const e of sameOrigin) unique.set(e.name, e)
  const assets = {
    count: unique.size,
    bytes: [...unique.values()].reduce((s, e) => s + (e.decodedBodySize || 0), 0),
    transferBytes: [...unique.values()].reduce((s, e) => s + (e.encodedBodySize || 0), 0),
  }
  const get = async (url: string) => {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' })
    return { url, body: await res.text() }
  }
  const first = await Promise.all(humanDataRequests(path).map(get))
  const all = [...first, ...(await Promise.all(followUpRequests(path, first).map(get)))]
  const api = all.map((a) => ({ url: a.url, bytes: new TextEncoder().encode(a.body).length }))
  const apiBytes = api.reduce((s, a) => s + a.bytes, 0)
  return { htmlBytes, assets, api, apiBytes, totalBytes: htmlBytes + assets.bytes + apiBytes }
}
