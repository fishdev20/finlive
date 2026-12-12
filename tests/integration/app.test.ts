import { describe, expect, it } from 'vitest'
import type { NetworkDocument, TrainDocument, TrainsDocument } from '@shared/domain'
import { ENV, fixture, fixtureFetch, meta, testApp } from '../helpers'

const json = async <T>(res: Response) => (await res.json()) as T

describe('REST API', () => {
  it('GET /api/health', async () => {
    const res = await testApp().request('/api/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ status: 'ok', schemaVersion: '2.0' })
  })

  it('GET /api/trains joins positions with schedules (GraphQL) and drops malformed records', async () => {
    const res = await testApp().request('/api/trains')
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
    const doc = await json<TrainsDocument>(res)
    const raw = fixture<unknown[]>('train-locations.json')
    // One malformed location, and one position GraphQL cannot link to a train (it carries no train number).
    expect(doc.data).toHaveLength(raw.length - 2)
    expect(doc.data.find((v) => v.vehicleNumber === String(meta.orphan))).toBeUndefined()
    expect(doc.freshness.sources.map((s) => s.id)).toEqual(['rail.vehicles', 'rail.stations'])
    const notDeparted = doc.data.find((v) => v.vehicleNumber === String(meta.notDeparted))!
    expect(notDeparted.trainType).not.toBeNull() // joined
    expect(notDeparted.status).toBe('unknown') // but no actual times yet
    expect(doc.data.every((v) => v.id.startsWith('digitraffic-rail:'))).toBe(true)
    expect(doc.freshness.stale).toBe(false)
  })

  it('applies filters and pagination', async () => {
    const { request } = testApp()
    const all = await json<TrainsDocument>(await request('/api/trains'))
    const ic = await json<TrainsDocument>(await request('/api/trains?trainType=IC'))
    expect(ic.data.length).toBeGreaterThan(0)
    expect(ic.data.every((v) => v.trainType === 'IC')).toBe(true)
    expect(ic.filters.applied.trainType).toBe('IC')

    const page = await json<TrainsDocument>(await request('/api/trains?limit=2&offset=2'))
    expect(page.data.map((v) => v.id)).toEqual(all.data.slice(2, 4).map((v) => v.id))
    expect(page.pagination).toEqual({ total: all.data.length, limit: 2, offset: 2, nextOffset: 4 })
  })

  it('validates query parameters with 400', async () => {
    const res = await testApp().request('/api/trains?limit=9999')
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'INVALID_QUERY', status: 400 } })
    expect((await testApp().request('/api/trains?bbox=1,2')).status).toBe(400)
    expect((await testApp().request('/api/trains/yesterday/9')).status).toBe(400)
  })

  it('GET /api/trains/:date/:number returns a timetable; unknown trains are 404', async () => {
    const { request } = testApp()
    const res = await request(`/api/trains/${meta.detail.date}/${meta.detail.number}`)
    expect(res.status).toBe(200)
    const doc = await json<TrainDocument>(res)
    expect(doc.data.timetable.length).toBeGreaterThan(2)
    expect(doc.data.position).not.toBeNull()
    // Route covers pass-through points too: a superset of the stops, in order, without repeats.
    const route = doc.data.routeStations
    const stops = [...new Set(doc.data.timetable.map((e) => e.station.code))]
    expect(route.length).toBeGreaterThan(stops.length)
    expect(route.filter((c) => stops.includes(c))).toEqual(stops)
    expect(route.some((c, i) => c === route[i - 1])).toBe(false)
    expect((await request(`/api/trains/${meta.detail.date}/424242`)).status).toBe(404)
  })

  it('stations: search, detail, departures, unknown code', async () => {
    const { request } = testApp()
    const search = await json<{ data: { code: string }[] }>(await request('/api/stations?search=hki'))
    expect(search.data[0]!.code).toBe('HKI')
    expect((await request('/api/stations/HKI')).status).toBe(200)
    const board = await json<{ data: { departures: unknown[] } }>(await request('/api/stations/hki/departures?limit=5'))
    expect(board.data.departures.length).toBeLessThanOrEqual(5)
    expect((await request('/api/stations/ZZZZ')).status).toBe(404)
    expect((await request('/api/stations/ZZZZ/departures')).status).toBe(404)
  })

  it('GET /api/network counts unknown separately from on time', async () => {
    const doc = await json<NetworkDocument>(await testApp().request('/api/network'))
    const n = doc.data
    expect(n.onTime + n.delayed + n.unknown + n.cancelledActive).toBe(n.activeVehicles)
    expect(n.unknown).toBeGreaterThanOrEqual(1) // not departed yet: no actual time, never "on time"
    expect(n.runningScheduled).toBeGreaterThan(0)
    expect(n.cancelledScheduled).not.toBeNull()
  })

  it('GET /api/trains.geojson uses [lon, lat]', async () => {
    const res = await testApp().request('/api/trains.geojson?limit=1')
    expect(res.headers.get('Content-Type')).toContain('application/geo+json')
    const fc = await json<{ features: { geometry: { coordinates: [number, number] } }[] }>(res)
    const [lon, lat] = fc.features[0]!.geometry.coordinates
    expect(lon).toBeGreaterThan(19)
    expect(lon).toBeLessThan(32)
    expect(lat).toBeGreaterThan(59)
  })

  it('unknown API routes are JSON 404s, never the SPA', async () => {
    for (const accept of ['text/html', 'application/json', undefined]) {
      const res = await testApp().request('/api/does-not-exist', accept)
      expect(res.status).toBe(404)
      expect(res.headers.get('Content-Type')).toContain('application/json')
    }
  })
})

describe('GraphQL vehicles and REST fallback', () => {
  const graphqlDown = (status = 503) => fixtureFetch((url) => (url.pathname.includes('graphql') ? new Response('', { status }) : undefined))

  it('falls back to the REST feeds when GraphQL fails, and says so', async () => {
    const f = graphqlDown()
    const doc = await json<TrainsDocument>(await testApp({ fetch: f }).request('/api/trains'))
    const raw = fixture<unknown[]>('train-locations.json')
    expect(doc.data).toHaveLength(raw.length - 1) // REST keeps unlinked positions as unknown
    expect(doc.data.find((v) => v.vehicleNumber === String(meta.orphan))!.status).toBe('unknown')
    expect(doc.freshness.sources.map((s) => [s.id, s.state])).toEqual([
      ['rail.locations', 'ok'],
      ['rail.schedules', 'ok'],
      ['rail.stations', 'ok'],
      ['rail.vehicles', 'error'],
    ])
    expect(f.calls).toContain('/api/v1/live-trains')
  })

  it('on the REST fallback, the day-wide cancelled count is unavailable rather than a window count', async () => {
    const n = (await json<NetworkDocument>(await testApp({ fetch: graphqlDown() }).request('/api/network'))).data
    expect(n.cancelledScheduled).toBeNull()
    expect(n.runningScheduled).toBeGreaterThan(0)
    const md = await (await testApp({ fetch: graphqlDown() }).request('/network', 'text/markdown')).text()
    expect(md).toContain('Cancelled today (Finnish departure date, all categories): unavailable')
  })

  it('reduced GraphQL timetables give the same summaries as full REST timetables', async () => {
    const viaGraphql = await json<TrainsDocument>(await testApp().request('/api/trains'))
    const viaRest = await json<TrainsDocument>(await testApp({ fetch: graphqlDown() }).request('/api/trains'))
    const pick = (v: TrainsDocument['data'][number]) => {
      const { fetchedAt: _f, ...rest } = v
      void _f
      return rest
    }
    const rest = new Map(viaRest.data.map((v) => [v.id, pick(v)]))
    expect(viaGraphql.data.length).toBeGreaterThan(5)
    for (const v of viaGraphql.data) expect(pick(v), v.id).toEqual(rest.get(v.id))
  })

  it('does not fetch /live-trains when GraphQL succeeds', async () => {
    const f = fixtureFetch()
    await testApp({ fetch: f }).request('/network', 'application/json')
    expect(f.calls.filter((c) => c.endsWith('/live-trains') || c.endsWith('/train-locations/latest'))).toEqual([])
  })

  it('a GraphQL errors array is a provider failure, not data', async () => {
    const f = fixtureFetch((url) => (url.pathname.includes('graphql') ? Response.json({ errors: [{ message: 'Validation error' }] }) : undefined))
    const doc = await json<TrainsDocument>(await testApp({ fetch: f }).request('/api/trains'))
    expect(doc.freshness.sources.find((s) => s.id === 'rail.vehicles')).toMatchObject({ state: 'error' })
    expect(doc.data.length).toBeGreaterThan(0) // served from the REST fallback
  })

  it('train pages use the per-train position, not the network-wide feeds', async () => {
    const f = fixtureFetch()
    const doc = await json<TrainDocument>(await testApp({ fetch: f }).request(`/api/trains/${meta.detail.date}/${meta.detail.number}`))
    expect(doc.data.position).not.toBeNull()
    expect(f.calls).toContain(`/api/v1/train-locations/latest/${meta.detail.number}`)
    expect(f.calls.some((c) => c.endsWith('/live-trains') || c.endsWith('/train-locations/latest') || c.includes('graphql'))).toBe(false)
  })
})

describe('provider failures', () => {
  it('returns 502 with a typed error when Digitraffic is down and nothing is cached', async () => {
    const down = fixtureFetch(() => new Response('', { status: 503 }))
    const res = await testApp({ fetch: down }).request('/api/trains')
    expect(res.status).toBe(502)
    expect(await res.json()).toMatchObject({ error: { code: 'UPSTREAM_UNAVAILABLE' } })
  })

  it('serves stale data with an explicit stale flag after a later failure', async () => {
    let fail = false
    const flaky = fixtureFetch(() => (fail ? new Response('', { status: 500 }) : undefined))
    const t = testApp({ fetch: flaky })
    expect((await t.request('/api/trains')).status).toBe(200)
    fail = true
    t.advance(60_000) // past the 10 s / 30 s TTLs, inside the stale windows
    const res = await t.request('/transport/trains', 'application/json')
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Data-Freshness')).toBe('stale')
    const doc = await json<TrainsDocument>(res)
    expect(doc.freshness.stale).toBe(true)
    expect(doc.freshness.sources.find((s) => s.id === 'rail.vehicles')).toMatchObject({ state: 'stale' })
    const md = await (await t.request('/transport/trains', 'text/markdown')).text()
    expect(md).toContain('STALE')
  })

  it('degrades gracefully when GraphQL and REST schedules fail: positions served, status unknown', async () => {
    const partial = fixtureFetch((url) => (url.pathname.endsWith('/live-trains') || url.pathname.includes('graphql') ? new Response('', { status: 500 }) : undefined))
    const res = await testApp({ fetch: partial }).request('/api/trains')
    expect(res.status).toBe(200)
    const doc = await json<TrainsDocument>(res)
    expect(doc.data.every((v) => v.status === 'unknown')).toBe(true)
    expect(doc.freshness.sources.find((s) => s.id === 'rail.schedules')).toMatchObject({ state: 'error' })
  })

  it('maps upstream timeouts to 504', async () => {
    const hang = fixtureFetch(() => new Promise<Response>(() => {}))
    const res = await testApp({ fetch: hang }).request('/api/network')
    expect(res.status).toBe(504)
    expect(await res.json()).toMatchObject({ error: { code: 'UPSTREAM_TIMEOUT' } })
  })

  it('reports source state on /api/sources', async () => {
    const partial = fixtureFetch((url) => (url.pathname.endsWith('/metadata/stations') ? new Response('', { status: 500 }) : undefined))
    const doc = await json<{ data: { id: string; state: string }[] }>(await testApp({ fetch: partial }).request('/api/sources'))
    expect(Object.fromEntries(doc.data.map((s) => [s.id, s.state]))).toEqual({
      'rail.vehicles': 'ok',
      'rail.stations': 'error',
      'hsl.vehicle-positions': 'ok',
      'hsl.trip-updates': 'ok',
      'hsl.service-alerts': 'ok',
      'hsl.static': 'ok',
      // No DIGITRANSIT_SUBSCRIPTION_KEY in the test env.
      'digitransit.departures': 'disabled',
    })
  })

  it('/api/sources never triggers the REST fallback feeds on its own', async () => {
    const f = fixtureFetch()
    await testApp({ fetch: f }).request('/api/sources')
    expect(f.calls.some((c) => c.endsWith('/live-trains') || c.endsWith('/train-locations/latest'))).toBe(false)
  })

  it('reuses cached snapshots instead of refetching within the TTL', async () => {
    const f = fixtureFetch()
    const t = testApp({ fetch: f })
    await t.request('/api/trains')
    await t.request('/network', 'application/json')
    const before = f.calls.length
    await t.request('/transport/trains', 'text/markdown')
    await t.request('/network', 'application/json')
    await t.request('/api/vehicles')
    await t.request('/transport/buses', 'text/markdown')
    await t.request('/disruptions', 'application/json')
    expect(f.calls.slice(before)).toEqual([])
  })
})

describe('same-URL content negotiation', () => {
  const pages = ['/', '/transport/trains', `/transport/trains/${meta.detail.date}/${meta.detail.number}`, '/stations/HKI', '/network']

  it.each(pages)('%s serves HTML, Markdown and JSON with Vary: Accept', async (path) => {
    const { request } = testApp()
    for (const [accept, type] of [
      ['text/html', 'text/html; charset=utf-8'],
      ['text/markdown', 'text/markdown; charset=utf-8'],
      ['application/json', 'application/json; charset=utf-8'],
    ] as const) {
      const res = await request(path, accept)
      expect(res.status, `${path} ${accept}`).toBe(200)
      expect(res.headers.get('Content-Type')).toBe(type)
      expect(res.headers.get('Vary')).toContain('Accept')
    }
  })

  it('defaults to HTML and returns 406 for unsupported types', async () => {
    const { request } = testApp()
    expect((await request('/network')).headers.get('Content-Type')).toContain('text/html')
    const res = await request('/network', 'image/png')
    expect(res.status).toBe(406)
    expect(res.headers.get('Vary')).toBe('Accept')
    expect((await request('/agent', 'text/markdown')).status).toBe(406)
  })

  it('honours q-values on a real route', async () => {
    const res = await testApp().request('/network', 'text/html;q=0.2, text/markdown;q=0.8, application/json;q=0.5')
    expect(res.headers.get('Content-Type')).toContain('text/markdown')
  })

  it('marks representations private so shared caches cannot mix them', async () => {
    const res = await testApp().request('/transport/trains', 'application/json')
    expect(res.headers.get('Cache-Control')).toContain('private')
    expect(res.headers.get('Link')).toContain('type="text/markdown"')
  })

  it('agent 404s follow the negotiated type; browsers get the SPA', async () => {
    const { request } = testApp()
    const md = await request(`/transport/trains/${meta.detail.date}/424242`, 'text/markdown')
    expect(md.status).toBe(404)
    expect(md.headers.get('Content-Type')).toContain('text/markdown')
    expect(await md.text()).toContain('# Error 404')
    expect((await request(`/transport/trains/${meta.detail.date}/424242`, 'text/html')).status).toBe(200)
    expect((await request('/transport/hovercraft', 'application/json')).status).toBe(404)
  })
})

describe('human / agent parity', () => {
  it('negotiated JSON equals the REST API document for the same query', async () => {
    const { request } = testApp()
    const page = await json<TrainsDocument>(await request('/transport/trains?trainType=IC&limit=5', 'application/json'))
    const api = await json<TrainsDocument>(await request('/api/trains?trainType=IC&limit=5'))
    expect(page.data).toEqual(api.data)
    expect(page.summary).toEqual(api.summary)
    expect(page.pagination).toEqual(api.pagination)
  })

  it('Markdown lists exactly the trains in the JSON representation', async () => {
    const { request } = testApp()
    const doc = await json<TrainsDocument>(await request('/transport/trains?limit=50', 'application/json'))
    const md = await (await request('/transport/trains?limit=50', 'text/markdown')).text()
    const rows = md.split('\n').filter((l) => l.includes('/transport/trains/') && l.startsWith('|'))
    expect(rows).toHaveLength(doc.data.length)
    for (const v of doc.data) expect(md).toContain(`/transport/trains/${v.departureDate}/${v.vehicleNumber}`)
  })

  it('network numbers match across representations', async () => {
    const { request } = testApp()
    const doc = await json<NetworkDocument>(await request('/network', 'application/json'))
    const md = await (await request('/network', 'text/markdown')).text()
    expect(md).toContain(`Active trains (with position): ${doc.data.activeVehicles}`)
    expect(md).toContain(`Unknown delay: ${doc.data.unknown}`)
  })
})

describe('discovery', () => {
  it('serves llms.txt, openapi.json and negotiated /docs', async () => {
    const { request } = testApp()
    const llms = await request('/llms.txt')
    expect(llms.headers.get('Content-Type')).toContain('text/markdown')
    expect(await llms.text()).toContain('Accept: text/markdown')
    const spec = await json<{ openapi: string; paths: Record<string, unknown> }>(await request('/openapi.json'))
    expect(spec.openapi).toBe('3.1.0')
    expect(Object.keys(spec.paths)).toContain('/api/trains')
    expect((await request('/docs', 'application/json')).headers.get('Content-Type')).toContain('application/json')
    expect((await request('/docs', 'text/markdown')).headers.get('Content-Type')).toContain('text/markdown')
  })
})

describe('GraphQL outage handling', () => {
  it('after a GraphQL failure, later requests skip it for 30 s and go straight to REST', async () => {
    const f = fixtureFetch((url) => (url.pathname.includes('graphql') ? new Response('', { status: 503 }) : undefined))
    const t = testApp({ fetch: f })
    await t.request('/api/trains')
    const graphqlCalls = () => f.calls.filter((c) => c.includes('graphql')).length
    const first = graphqlCalls()
    expect(first).toBeGreaterThan(0)
    t.advance(15_000) // REST snapshots expire (10 s), the GraphQL failure marker does not
    const doc = (await (await t.request('/api/trains')).json()) as TrainsDocument
    expect(graphqlCalls()).toBe(first)
    expect(doc.freshness.sources.find((s) => s.id === 'rail.vehicles')).toMatchObject({ state: 'error' })
    t.advance(30_000)
    await t.request('/api/trains')
    expect(graphqlCalls()).toBeGreaterThan(first)
  })
})

describe('HTTP details', () => {
  it('Link alternates keep the query string', async () => {
    const res = await testApp().request('/transport/trains?limit=3&trainType=IC', 'text/markdown')
    expect(res.headers.get('Link')).toContain('</transport/trains?limit=3&trainType=IC>; rel="alternate"; type="application/json"')
    const html = await testApp().request('/transport/trains?limit=3', 'text/html')
    expect(html.headers.get('Link')).toContain('</transport/trains?limit=3>')
  })

  it('Markdown 400s list the invalid parameters, like the JSON body', async () => {
    const res = await testApp().request('/transport/trains?limit=9999', 'text/markdown')
    expect(res.status).toBe(400)
    expect(await res.text()).toMatch(/- `limit`: /)
  })

  it('HEAD returns the negotiated headers without a body', async () => {
    const { app } = testApp()
    const res = await app.request('/network', { method: 'HEAD', headers: { Accept: 'text/markdown' } }, ENV)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8')
    expect(await res.text()).toBe('')
  })

  it('every response carries a request id, and one structured log line is written per request', async () => {
    const t = testApp()
    const res = await t.app.request('/transport/trains', { headers: { Accept: 'text/markdown', 'cf-ray': 'abc123-HEL' } }, ENV)
    expect(res.headers.get('X-Request-Id')).toBe('abc123-HEL')
    expect((await t.request('/api/health')).headers.get('X-Request-Id')).toMatch(/^[0-9a-f-]{36}$/)
    const entry = t.logs[0]!
    expect(entry).toMatchObject({ level: 'info', msg: 'request', requestId: 'abc123-HEL', method: 'GET', path: '/transport/trains', status: 200, representation: 'markdown' })
    expect(entry.cache.map((e) => [e.key, e.result])).toEqual(expect.arrayContaining([['rail.vehicles', 'miss'], ['rail.stations', 'miss']]))
    expect(entry.upstream.some((u) => u.method === 'POST' && u.path === '/api/v2/graphql/graphql' && u.status === 200)).toBe(true)
    await t.request('/transport/trains', 'application/json')
    expect(t.logs.at(-1)!.cache.find((e) => e.key === 'rail.vehicles')).toMatchObject({ result: 'hit' })
  })

  it('an upstream failure is logged as an error with the provider status', async () => {
    const t = testApp({ fetch: fixtureFetch(() => new Response('', { status: 503 })) })
    await t.request('/api/trains')
    expect(t.logs[0]).toMatchObject({ level: 'error', status: 502 })
    expect(t.logs[0]!.upstream.every((u) => u.status === 503)).toBe(true)
  })
})
