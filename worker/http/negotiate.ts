/**
 * HTTP content negotiation over the Accept header (RFC 9110 §12.5.1).
 *
 * - media ranges with q-values; q=0 means "not acceptable"
 * - wildcards (`*\/*`, `text/*`); the most specific matching range decides a type's q
 * - ties in q go to the more specific match, then to server preference order
 * - no / empty Accept header → first available representation (HTML)
 * - nothing acceptable → null (caller answers 406)
 */

export const REPRESENTATIONS = {
  html: 'text/html',
  markdown: 'text/markdown',
  json: 'application/json',
} as const

export type Representation = keyof typeof REPRESENTATIONS

/** Server preference when the client rates several equally. */
const SERVER_ORDER: Representation[] = ['html', 'markdown', 'json']

export interface MediaRange {
  type: string
  subtype: string
  q: number
}

export function parseAccept(header: string): MediaRange[] {
  const ranges: MediaRange[] = []
  for (const part of header.split(',')) {
    const [mediaType, ...params] = part.trim().split(';')
    const match = /^([\w.+*-]+)\/([\w.+*-]+)$/.exec(mediaType?.trim().toLowerCase() ?? '')
    if (!match) continue
    const [, type, subtype] = match as unknown as [string, string, string]
    if (type === '*' && subtype !== '*') continue // `*/json` is not a valid range
    let q = 1
    for (const p of params) {
      const [k, v] = p.split('=').map((s) => s.trim())
      if (k?.toLowerCase() === 'q') {
        const n = Number(v)
        q = Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1
      }
    }
    ranges.push({ type, subtype, q })
  }
  return ranges
}

/** Specificity of `range` for `mediaType`: 3 exact, 2 `type/*`, 1 `*\/*`, 0 no match. */
function specificity(range: MediaRange, mediaType: string) {
  const [type, subtype] = mediaType.split('/')
  if (range.type === type && range.subtype === subtype) return 3
  if (range.type === type && range.subtype === '*') return 2
  if (range.type === '*' && range.subtype === '*') return 1
  return 0
}

export function negotiate(accept: string | null | undefined, available: readonly Representation[]): Representation | null {
  if (available.length === 0) return null
  const ordered = SERVER_ORDER.filter((r) => available.includes(r))
  if (!accept || !accept.trim()) return ordered[0]!
  const ranges = parseAccept(accept)
  // An Accept header with nothing parseable is treated as absent.
  if (ranges.length === 0) return ordered[0]!

  let best: { rep: Representation; q: number; spec: number } | null = null
  for (const rep of ordered) {
    let q = 0
    let spec = 0
    for (const range of ranges) {
      const s = specificity(range, REPRESENTATIONS[rep])
      if (s > spec) {
        spec = s
        q = range.q
      }
    }
    if (q <= 0) continue
    if (!best || q > best.q || (q === best.q && spec > best.spec)) best = { rep, q, spec }
  }
  return best?.rep ?? null
}
