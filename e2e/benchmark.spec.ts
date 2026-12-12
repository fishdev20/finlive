/**
 * Loading-path benchmark (opt-in: `pnpm bench:human`). Deterministic: the
 * Worker reads the committed fixtures through scripts/fixture-server.mjs.
 *
 * For each resource it measures four ways of getting the same information:
 * - browser:   everything the browser downloads from this origin to render the
 *              page with data (HTML, JS, CSS, fonts, API calls). Third-party
 *              map tiles/styles are mocked offline and excluded.
 * - direct:    the Digitraffic requests a client would make itself to answer
 *              the same question (sent to the local fixture server; it does
 *              not gzip, so these are decoded bytes).
 * - markdown / json: one negotiated request to the same URL.
 *
 * Per path: request count, decoded bytes, transfer bytes where the browser
 * reports them, wall time on this machine, records returned, a parity check
 * (Markdown lists the same trains as JSON) and an ESTIMATED token count
 * (characters / 4, not a tokenizer). Results are printed and attached to the
 * report; they are not assertions, apart from the parity check.
 */
import { test, expect, meta } from './fixtures.ts'

const PROVIDER = 'http://127.0.0.1:4599'
const estTokens = (chars: number) => Math.round(chars / 4)

interface Case {
  path: string
  /** Provider requests that answer the same question without FinLive. */
  direct: string[]
  /** What the direct path still lacks (e.g. the static GTFS needed to know a vehicle's mode). */
  directNote?: string
  /** Record identifiers that must appear in the Markdown for each JSON record. */
  ids?: (record: Record<string, unknown>) => string
}

const CASES: Case[] = [
  { path: '/transport/trains', direct: ['/api/v1/train-locations/latest', '/api/v1/live-trains', '/api/v1/metadata/stations'] },
  {
    path: `/transport/trains/${meta.detail.date}/${meta.detail.number}`,
    direct: [`/api/v1/trains/${meta.detail.date}/${meta.detail.number}`, `/api/v1/train-locations/latest/${meta.detail.number}`, '/api/v1/metadata/stations'],
  },
  { path: '/network', direct: ['/api/v1/train-locations/latest', '/api/v1/live-trains'] },
  // Phase 2. HSL feeds are protobuf: their token estimate is meaningless (binary) and is reported as null.
  {
    path: '/transport?mode=tram',
    direct: ['/realtime/vehicle-positions/v2/hsl', '/realtime/trip-updates/v2/hsl'],
    directNote: 'protobuf; mode needs the static GTFS routes table (hsl.zip, ~92 MB), not counted',
    ids: (r) => encodeURIComponent(String(r.id)),
  },
  {
    path: `/stops/${encodeURIComponent('hsl:1113131')}`,
    direct: ['/realtime/trip-updates/v2/hsl'],
    directNote: 'protobuf; stop and route names need the static GTFS, not counted',
  },
  { path: '/disruptions', direct: ['/realtime/service-alerts/v2/hsl'], directNote: 'protobuf', ids: (r) => String(r.id) },
]

for (const c of CASES) {
  test(`@bench loading path ${c.path}`, async ({ page, request, baseURL }, info) => {
    // Browser path
    const byKind: Record<string, { count: number; bytes: number; transferBytes: number }> = {}
    const pending: Promise<void>[] = []
    page.on('response', (res) => {
      if (!res.url().startsWith(baseURL!)) return
      pending.push(
        (async () => {
          const type = res.request().resourceType()
          const kind = type === 'document' ? 'html' : type === 'script' ? 'js' : type === 'stylesheet' ? 'css' : type === 'font' ? 'font' : res.url().includes('/api/') ? 'api' : 'other'
          const body = await res.body().catch(() => Buffer.alloc(0))
          const sizes = await res.request().sizes().catch(() => null)
          byKind[kind] ??= { count: 0, bytes: 0, transferBytes: 0 }
          byKind[kind].count++
          byKind[kind].bytes += body.length
          byKind[kind].transferBytes += sizes ? sizes.responseBodySize + sizes.responseHeadersSize : 0
        })(),
      )
    })
    const t0 = Date.now()
    await page.goto(c.path, { waitUntil: 'networkidle' })
    const browserMs = Date.now() - t0
    await Promise.all(pending)
    const sum = (k: 'count' | 'bytes' | 'transferBytes') => Object.values(byKind).reduce((s, x) => s + x[k], 0)

    // Direct provider path
    const d0 = Date.now()
    let directBytes = 0
    const binary = c.direct.some((p) => p.startsWith('/realtime/'))
    for (const p of c.direct) directBytes += (await (await request.get(PROVIDER + p)).body()).length
    const directMs = Date.now() - d0

    // Negotiated representations
    const fetchRep = async (accept: string) => {
      const a0 = Date.now()
      const res = await request.get(c.path, { headers: { Accept: accept } })
      const text = await res.text()
      return { status: res.status(), text, ms: Date.now() - a0, bytes: Buffer.byteLength(text) }
    }
    const md = await fetchRep('text/markdown')
    const json = await fetchRep('application/json')
    const doc = JSON.parse(json.text) as { data: unknown; pagination: { total: number } | null }

    // Parity: every record of the JSON list appears in the Markdown.
    let parity = 'n/a (single record)'
    if (Array.isArray(doc.data)) {
      // Phase 1 train lists carry vehicleNumber (an earlier version read trainNumber, i.e. compared the string "undefined").
      const key = c.ids ?? ((r: Record<string, unknown>) => String(r.vehicleNumber))
      const keys = (doc.data as Record<string, unknown>[]).map(key)
      expect(keys.every((k) => k && k !== "undefined"), "parity keys must be real values").toBe(true)
      const missing = keys.filter((k) => !md.text.includes(k))
      expect(missing, 'records in JSON but not in Markdown').toEqual([])
      parity = `ok (${keys.length} records in both)`
    }

    const result = {
      path: c.path,
      browser: { requests: sum('count'), bytes: sum('bytes'), transferBytes: sum('transferBytes'), ms: browserMs, byKind },
      direct: { requests: c.direct.length, bytes: directBytes, ms: directMs, estTokens: binary ? null : estTokens(directBytes), note: c.directNote ?? null },
      markdown: { status: md.status, bytes: md.bytes, ms: md.ms, estTokens: estTokens(md.text.length) },
      json: {
        status: json.status,
        bytes: json.bytes,
        ms: json.ms,
        estTokens: estTokens(json.text.length),
        records: Array.isArray(doc.data) ? doc.data.length : 1,
        total: doc.pagination?.total ?? null,
      },
      parity,
    }
    console.log('BENCH ' + JSON.stringify(result))
    await info.attach('benchmark.json', { body: JSON.stringify(result, null, 2), contentType: 'application/json' })
  })
}
