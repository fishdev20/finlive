/**
 * Phase 2 integration: the unified transport API and pages over the
 * Digitraffic + HSL + (synthetic) Digitransit fixtures, through the real Hono
 * app, services, caches and provider adapters. Upstreams are faked by
 * fixtureFetch; nothing here touches the network.
 */
/// <reference types="node" />
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type {
  DisruptionsDocument,
  NetworkDocument,
  RouteDocument,
  RoutesDocument,
  StopDocument,
  StopsDocument,
  VehicleDocument,
  VehiclesDocument,
} from '@shared/domain'
import type { SourcesDocument } from '@shared/domain'
import { DIGITRANSIT_URL, ENV_WITH_DIGITRANSIT, HSL_BASE_URL, fixtureFetch, meta, testApp } from '../helpers'
import { decodeFeed, digitransitFixture, encodeFeed, hslFixture, hslMeta } from '../hsl-fixtures'

const json = async <T>(res: Response) => (await res.json()) as T
const RAIL_1632 = `digitraffic-rail:${hslMeta.duplicate.digitraffic.date}:${hslMeta.duplicate.digitraffic.number}`
const HSL_1099 = `hsl:${hslMeta.duplicate.hsl}`
const BUSY_STOP = `hsl:${hslMeta.busyStop}`
const enc = encodeURIComponent

const hslDown = (status = 503) => fixtureFetch((url) => (url.origin === HSL_BASE_URL ? new Response('down', { status }) : undefined))
const railDown = () => fixtureFetch((url) => (url.host === 'dt.test' ? new Response('down', { status: 503 }) : undefined))

/** Static assets as the Workers ASSETS binding would serve them (public/ is the asset root). */
const publicAssets = async (path: string) => {
  try {
    const body = await readFile(fileURLToPath(new URL(`../../public${path}`, import.meta.url).href))
    return new Response(body, { headers: { 'Content-Type': 'application/json' } })
  } catch {
    return new Response('not found', { status: 404 })
  }
}

describe('unified vehicles', () => {
  it('combines Digitraffic trains with HSL bus, tram, metro and ferry vehicles', async () => {
    const doc = await json<VehiclesDocument>(await testApp().request('/api/vehicles?limit=500'))
    expect(doc.resource).toBe('vehicles')
    const modes = Object.fromEntries(doc.summary.byMode.map((m) => [m.mode ?? 'unknown', m.count]))
    expect(modes).toMatchObject({ bus: expect.any(Number), tram: expect.any(Number), metro: expect.any(Number), ferry: 1, train: expect.any(Number) })
    expect(doc.source.name).toContain('HSL')
    expect(doc.warnings).toEqual([])
    expect(doc.freshness.sources.map((s) => s.id)).toEqual(expect.arrayContaining(['rail.vehicles', 'hsl.vehicle-positions', 'hsl.trip-updates']))
  })

  it('merges the commuter train both providers report, once, with an explanation', async () => {
    const doc = await json<VehiclesDocument>(await testApp().request('/api/vehicles?limit=500'))
    expect(doc.summary.identity).toEqual({ merged: 1, ambiguous: 0, conflict: 0 })
    const ids = doc.data.map((v) => v.id)
    expect(ids).toContain(RAIL_1632)
    expect(ids).not.toContain(HSL_1099)
    const merged = doc.data.find((v) => v.id === RAIL_1632)!
    expect(merged.identity).toBe('merged')
    expect(merged.providers.map((p) => p.provider)).toEqual(['digitraffic', 'hsl'])
    expect(merged.identityNote).toMatch(/line H and scheduled departure/)
    // Rail keeps the delay; HSL contributes its route.
    expect(merged.delaySeconds).not.toBeNull()
    expect(merged.routeId).toBe('hsl:3001H')
  })

  it('warns about possible duplicate trains on the list, not on the page of an unrelated vehicle', async () => {
    // Move the HSL copy of the duplicated train far away, so the pair conflicts instead of merging.
    const feed = decodeFeed(hslFixture('vehicle-positions.pb'))
    feed.entity.find((e) => e.vehicle?.vehicle?.id === hslMeta.duplicate.hsl)!.vehicle.position.latitude = 61.5
    const moved = new Uint8Array(encodeFeed(feed))
    const app = () => testApp({ fetch: fixtureFetch((url) => (url.pathname.includes('vehicle-positions') ? new Response(moved) : undefined)) })
    const list = await json<VehiclesDocument>(await app().request('/api/vehicles?limit=500'))
    expect(list.summary.identity.conflict).toBe(2)
    expect(list.warnings?.join(' ')).toMatch(/could not be matched safely/)
    const tram = list.data.find((v) => v.mode === 'tram')!
    expect((await json<VehicleDocument>(await app().request(`/api/vehicles/${enc(tram.id)}`))).warnings).toEqual([])
    const train = await json<VehicleDocument>(await app().request(`/api/vehicles/${enc(HSL_1099)}`))
    expect(train.data.identity).toBe('conflict')
    expect(train.data.identityNote).toBeTruthy()
  })

  it('resolves the merged HSL record id to the unified vehicle', async () => {
    const res = await testApp().request(`/api/vehicles/${enc(HSL_1099)}`)
    expect(res.status).toBe(200)
    const doc = await json<VehicleDocument>(res)
    expect(doc.data.id).toBe(RAIL_1632)
    expect(doc.summary.aliasOf).toBe(RAIL_1632)
    expect(doc.url).toBe(`/transport/vehicles/${enc(RAIL_1632)}`)
  })

  it('keeps unknown values null: no position, heading, speed or delay is invented', async () => {
    const doc = await json<VehiclesDocument>(await testApp().request('/api/vehicles?provider=hsl&limit=500'))
    const byId = new Map(doc.data.map((v) => [v.id, v]))
    // Invalid longitude 250.011: vehicle kept, position dropped.
    expect(byId.get('hsl:90/2005')).toMatchObject({ latitude: null, longitude: null })
    // No position at all.
    expect(byId.get('hsl:22/999')).toMatchObject({ latitude: null, speedKmh: null, headingDegrees: null })
    // Bearing 0 with speed 0: heading unknown, speed a real zero.
    expect(byId.get('hsl:12/997')).toMatchObject({ headingDegrees: null, speedKmh: 0 })
    // Route missing from the static index: mode unknown, not guessed.
    expect(byId.get('hsl:18/998')).toMatchObject({ mode: null, label: 'Vehicle 18/998' })
    // HSL GTFS-RT carries no delay: never reported as on time.
    expect(doc.data.every((v) => v.delaySeconds === null && v.status !== 'on_time')).toBe(true)
    // The entity without a vehicle id was rejected, not shown.
    expect(doc.data.some((v) => v.id.includes('orphan'))).toBe(false)
  })

  it('filters by mode, route, radius and sorts by distance', async () => {
    const t = testApp()
    const trams = await json<VehiclesDocument>(await t.request('/api/vehicles?mode=tram'))
    expect(trams.data.length).toBeGreaterThan(0)
    expect(trams.data.every((v) => v.mode === 'tram')).toBe(true)

    const r548 = await json<VehiclesDocument>(await t.request('/api/vehicles?route=548'))
    expect(r548.data.map((v) => v.routeName)).toEqual(r548.data.map(() => '548'))

    // Around Helsinki central railway station, 3 km.
    const near = await json<VehiclesDocument>(await t.request('/api/vehicles?lat=60.1719&lon=24.9414&radius=3000'))
    const d = near.data.map((v) => v.distanceMeters!)
    expect(d.length).toBeGreaterThan(0)
    expect(d.every((x) => x <= 3000)).toBe(true)
    expect([...d].sort((a, b) => a - b)).toEqual(d)
    expect(near.filters.applied.sort).toBe('distance')
  })

  it('minDelay is in seconds and unknown delay never matches', async () => {
    const doc = await json<VehiclesDocument>(await testApp().request('/api/vehicles?minDelay=60&limit=500'))
    expect(doc.data.every((v) => v.delaySeconds !== null && v.delaySeconds >= 60)).toBe(true)
    expect(doc.data.some((v) => v.provider === 'hsl' && v.identity === 'single')).toBe(false)
  })

  it('rejects invalid queries with 400 and the offending parameter', async () => {
    const t = testApp()
    for (const q of ['minSpeed=50&maxSpeed=10', 'radius=500', 'lat=60.1', 'mode=hovercraft', 'sort=distance', 'radius=999999&lat=60&lon=24', 'limit=2001', 'unknown=1']) {
      const res = await t.request(`/api/vehicles?${q}`)
      expect(res.status, q).toBe(400)
      expect(await json<{ error: { code: string } }>(res)).toMatchObject({ error: { code: 'INVALID_QUERY' } })
    }
  })

  it('needs encoded ids: an unencoded slash is not a vehicle route', async () => {
    const t = testApp()
    expect((await t.request(`/api/vehicles/${enc('hsl:18/168')}`)).status).toBe(200)
    expect((await t.request('/api/vehicles/hsl:18/168')).status).toBe(404)
    expect((await t.request(`/api/vehicles/${enc('hsl:no/such')}`)).status).toBe(404)
    expect((await t.request(`/api/vehicles/${enc('<script>')}`)).status).toBe(400)
  })

  it('fetches only the providers a query needs', async () => {
    const f = fixtureFetch()
    await testApp({ fetch: f }).request('/api/vehicles?mode=bus')
    expect(f.calls.some((c) => !c.startsWith(HSL_BASE_URL))).toBe(false)
    const g = fixtureFetch()
    await testApp({ fetch: g }).request('/api/vehicles?provider=digitraffic')
    expect(g.calls.some((c) => c.startsWith(HSL_BASE_URL))).toBe(false)
  })
})

describe('provider failure isolation', () => {
  it('an HSL outage leaves trains working, with a warning and a source error', async () => {
    const res = await testApp({ fetch: hslDown() }).request('/api/vehicles?limit=500')
    expect(res.status).toBe(200)
    const doc = await json<VehiclesDocument>(res)
    expect(doc.data.length).toBeGreaterThan(0)
    expect(doc.data.every((v) => v.mode === 'train' && v.provider === 'digitraffic')).toBe(true)
    expect(doc.warnings?.join(' ')).toMatch(/HSL realtime data is unavailable/)
    expect(doc.freshness.sources.find((s) => s.id === 'hsl.vehicle-positions')).toMatchObject({ state: 'error' })
  })

  it('a Digitraffic outage leaves HSL working', async () => {
    const doc = await json<VehiclesDocument>(await testApp({ fetch: railDown() }).request('/api/vehicles?limit=500'))
    expect(doc.data.every((v) => v.provider === 'hsl')).toBe(true)
    expect(doc.warnings?.join(' ')).toMatch(/Digitraffic railway data is unavailable/)
  })

  it('fails with 502 only when every needed provider is down', async () => {
    const res = await testApp({ fetch: hslDown() }).request('/transport/buses', 'application/json')
    expect(res.status).toBe(502)
    expect(await json<{ error: { code: string } }>(res)).toMatchObject({ error: { code: 'UPSTREAM_UNAVAILABLE' } })
  })

  it('serves a stale HSL snapshot when a refresh fails, and says so', async () => {
    let down = false
    const f = fixtureFetch((url) => (down && url.origin === HSL_BASE_URL ? new Response('down', { status: 503 }) : undefined))
    const t = testApp({ fetch: f })
    await t.request('/api/vehicles?mode=bus')
    down = true
    t.advance(30_000) // past the 10 s TTL, within the 60 s stale window
    const res = await t.request('/api/vehicles?mode=bus')
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Data-Freshness')).toBe('stale')
    const doc = await json<VehiclesDocument>(res)
    expect(doc.data.length).toBeGreaterThan(0)
    expect(doc.freshness.sources.find((s) => s.id === 'hsl.vehicle-positions')).toMatchObject({ state: 'stale' })
    expect(doc.warnings?.join(' ')).toMatch(/hsl.vehicle-positions is stale/)
  })

  it('an undecodable HSL feed is an upstream error, not a crash', async () => {
    const f = fixtureFetch((url) => (url.origin === HSL_BASE_URL ? new Response(new Uint8Array([0xff, 0xff, 0xff, 0x07]), { status: 200 }) : undefined))
    const res = await testApp({ fetch: f }).request('/api/vehicles?mode=bus')
    expect(res.status).toBe(502)
    expect(await json<{ error: { code: string } }>(res)).toMatchObject({ error: { code: 'UPSTREAM_INVALID_RESPONSE' } })
  })

  it('the network page keeps rail figures when HSL is down', async () => {
    const doc = await json<NetworkDocument>(await testApp({ fetch: hslDown() }).request('/api/network'))
    expect(doc.data.activeVehicles).toBeGreaterThan(0)
    expect(doc.data.transit?.byProvider.find((p) => p.provider === 'hsl')).toMatchObject({ state: 'error', records: 0 })
    expect(doc.warnings?.join(' ')).toMatch(/HSL/)
  })
})

describe('network summary', () => {
  it('adds a multimodal summary where a merged train counts once', async () => {
    const t = testApp()
    const net = await json<NetworkDocument>(await t.request('/api/network'))
    const all = await json<VehiclesDocument>(await t.request('/api/vehicles?limit=500'))
    const transit = net.data.transit!
    expect(transit.vehicles).toBe(all.summary.matched)
    expect(transit.identity.merged).toBe(1)
    expect(transit.delay.known + transit.delay.unknown).toBeLessThanOrEqual(transit.vehicles)
    expect(transit.activeDisruptions).toBe(6)
    expect(transit.coverage).not.toBeNull()
  })
})

describe('stops and departures', () => {
  it('searches HSL stops and railway stations together', async () => {
    const doc = await json<StopsDocument>(await testApp().request('/api/stops?search=pasila&limit=1000'))
    expect(doc.data.some((s) => s.provider === 'hsl')).toBe(true)
    expect(doc.data.some((s) => s.id === 'digitraffic-rail:PSL')).toBe(true)
  })

  it('radius search returns stops within the radius, nearest first', async () => {
    const doc = await json<StopsDocument>(await testApp().request('/api/stops?lat=60.1719&lon=24.9414&radius=300'))
    const d = doc.data.map((s) => s.distanceMeters!)
    expect(d.length).toBeGreaterThan(0)
    expect(d.every((x) => x <= 300)).toBe(true)
    expect([...d].sort((a, b) => a - b)).toEqual(d)
  })

  it('without a Digitransit key, departures are trip-update predictions with unknown delay', async () => {
    const res = await testApp().request(`/api/stops/${enc(BUSY_STOP)}/departures`)
    expect(res.status).toBe(200)
    const doc = await json<StopDocument>(res)
    expect(doc.summary.departuresSource).toBe('hsl-trip-updates')
    expect(doc.data.departures!.length).toBeGreaterThan(0)
    expect(doc.data.departures!.every((d) => d.delaySeconds === null && d.scheduledAt === null)).toBe(true)
    expect(doc.warnings?.join(' ')).toMatch(/Digitransit is not configured/)
  })

  it('with a key, uses Digitransit and sends the key only to Digitransit', async () => {
    const f = fixtureFetch()
    const t = testApp({ fetch: f, env: ENV_WITH_DIGITRANSIT })
    const doc = await json<StopDocument>(await t.request(`/api/stops/${enc(BUSY_STOP)}/departures`))
    expect(doc.summary.departuresSource).toBe('digitransit')
    const deps = doc.data.departures!
    expect(deps.find((d) => d.routeName === '77')).toMatchObject({ delaySeconds: 120, realtime: true })
    // Scheduled-only entry: a delay is not claimed.
    expect(deps.find((d) => d.routeName === '1')).toMatchObject({ realtime: false, delaySeconds: null })
    expect(deps.some((d) => d.cancelled)).toBe(true)
    expect(doc.warnings?.join(' ')).toMatch(/failed validation/)
    const keyed = f.headers.filter((h) => h.headers.get('digitransit-subscription-key'))
    expect(keyed.map((h) => h.url)).toEqual([DIGITRANSIT_URL])
    // The key is never logged.
    expect(JSON.stringify(t.logs)).not.toContain(ENV_WITH_DIGITRANSIT.DIGITRANSIT_SUBSCRIPTION_KEY)
  })

  it('reports a partial GraphQL response as a warning', async () => {
    const f = fixtureFetch((url) => (url.href === DIGITRANSIT_URL ? Response.json(digitransitFixture('stop-departures-partial.json')) : undefined))
    const doc = await json<StopDocument>(await testApp({ fetch: f, env: ENV_WITH_DIGITRANSIT }).request(`/api/stops/${enc(BUSY_STOP)}/departures`))
    expect(doc.summary.departuresSource).toBe('digitransit')
    expect(doc.warnings?.join(' ')).toMatch(/partial response/)
  })

  it('falls back to trip updates when Digitransit fails', async () => {
    const f = fixtureFetch((url) => (url.href === DIGITRANSIT_URL ? new Response('nope', { status: 401 }) : undefined))
    const doc = await json<StopDocument>(await testApp({ fetch: f, env: ENV_WITH_DIGITRANSIT }).request(`/api/stops/${enc(BUSY_STOP)}/departures`))
    expect(doc.summary.departuresSource).toBe('hsl-trip-updates')
    expect(doc.freshness.sources.find((s) => s.id === 'digitransit.departures')).toMatchObject({ state: 'error' })
    expect(doc.warnings?.join(' ')).toMatch(/Digitransit is unavailable/)
  })

  it('railway stations are stops with Digitraffic departures', async () => {
    const doc = await json<StopDocument>(await testApp().request(`/stops/${enc('digitraffic-rail:HKI')}`, 'application/json'))
    expect(doc.data.stop.name).toMatch(/Helsinki/)
    expect(doc.summary.departuresSource).toBe('digitraffic')
  })

  it('/api/stops/:id has no departures and does not fetch realtime', async () => {
    const f = fixtureFetch()
    const doc = await json<StopDocument>(await testApp({ fetch: f }).request(`/api/stops/${enc(BUSY_STOP)}`))
    expect(doc.data.departures).toBeNull()
    expect(f.calls.some((c) => c.includes('trip-updates'))).toBe(false)
  })

  it('unknown and malformed stop ids', async () => {
    const t = testApp()
    expect((await t.request(`/api/stops/${enc('hsl:0000000')}`)).status).toBe(404)
    expect((await t.request(`/api/stops/${enc('hsl:../../x')}`)).status).toBe(400)
  })
})

describe('routes', () => {
  it('lists routes by mode in natural order', async () => {
    const doc = await json<RoutesDocument>(await testApp().request('/api/routes?mode=metro'))
    expect(doc.data.map((r) => r.shortName)).toEqual(['M1', 'M1B', 'M2', 'M2B'])
  })

  it('route detail has patterns with provider shapes, live vehicle count and alerts', async () => {
    const doc = await json<RouteDocument>(await testApp({ assets: publicAssets }).request(`/api/routes/${enc('hsl:31M1')}`))
    expect(doc.data.patterns!.length).toBeGreaterThan(0)
    expect(doc.data.patterns![0]).toMatchObject({ geometrySource: 'provider-shape' })
    expect(doc.data.patterns![0]!.stops.length).toBeGreaterThan(5)
    expect(doc.summary.activeVehicles).toBe(1)
    // Active alert 333675 lists M1; the expired synthetic alert does not count.
    expect(doc.data.alerts.map((a) => a.id)).toEqual(['hsl:333675'])
  })

  it('without the assets binding, the route is returned with a warning', async () => {
    const doc = await json<RouteDocument>(await testApp().request(`/api/routes/${enc('hsl:31M1')}`))
    expect(doc.data.patterns).toEqual([])
    expect(doc.warnings?.join(' ')).toMatch(/geometry/)
  })
})

describe('disruptions', () => {
  it('lists active alerts by default and all with include=all', async () => {
    const t = testApp()
    const active = await json<DisruptionsDocument>(await t.request('/api/disruptions'))
    const all = await json<DisruptionsDocument>(await t.request('/api/disruptions?include=all'))
    expect(active.data.every((a) => a.active)).toBe(true)
    expect(active.summary.matched).toBe(6)
    expect(all.summary.matched).toBe(hslMeta.alerts)
  })

  it('filters by mode and route name', async () => {
    const t = testApp()
    const metro = await json<DisruptionsDocument>(await t.request('/api/disruptions?mode=metro&include=all'))
    expect(metro.data.every((a) => a.modes.includes('metro'))).toBe(true)
    const r55 = await json<DisruptionsDocument>(await t.request('/api/disruptions?route=55'))
    expect(r55.data.map((a) => a.id)).toEqual(['hsl:342092'])
  })

  it('escapes provider text in Markdown', async () => {
    const md = await (await testApp().request('/disruptions', 'text/markdown')).text()
    expect(md).toContain('Detour')
    expect(md).not.toContain('<b>')
    // Brackets are escaped, so no link can form.
    expect(md).not.toMatch(/(?<!\\)\]\(javascript:/)
    expect(md).toContain('\\[click\\](javascript:')
    expect(md).toContain('\\<b\\>')
  })
})

describe('negotiated Phase 2 pages', () => {
  const pages = [
    '/transport',
    '/transport/buses',
    '/transport/trams',
    '/transport/metro',
    '/transport/ferries',
    `/transport/vehicles/${enc('hsl:18/168')}`,
    '/routes',
    `/routes/${enc('hsl:31M1')}`,
    `/stops/${enc(BUSY_STOP)}`,
    '/disruptions',
  ]

  it.each(pages)('%s serves HTML, Markdown and JSON from the same URL', async (path) => {
    const t = testApp()
    const html = await t.request(path, 'text/html')
    expect(html.status).toBe(200)
    expect(html.headers.get('Content-Type')).toMatch(/text\/html/)
    expect(html.headers.get('Vary')).toBe('Accept')
    const md = await t.request(path, 'text/markdown')
    expect(md.status).toBe(200)
    expect(md.headers.get('Content-Type')).toMatch(/text\/markdown/)
    expect(await md.text()).toMatch(/^# /)
    const js = await t.request(path, 'application/json')
    expect(js.status).toBe(200)
    expect((await json<{ schemaVersion: string }>(js)).schemaVersion).toBe('2.0')
  })

  it('agent JSON of a page equals the API document', async () => {
    const t = testApp()
    const page = await json<VehiclesDocument>(await t.request('/transport/trams', 'application/json'))
    const api = await json<VehiclesDocument>(await t.request('/api/vehicles?mode=tram'))
    expect(page.data).toEqual(api.data)
    expect(page.summary).toEqual(api.summary)
  })

  it('mode presets fix the mode and reject a conflicting one', async () => {
    const t = testApp()
    const buses = await json<VehiclesDocument>(await t.request('/transport/buses', 'application/json'))
    expect(buses.data.every((v) => v.mode === 'bus')).toBe(true)
    expect(buses.filters.available.some((f) => f.name === 'mode')).toBe(false)
    expect((await t.request('/transport/buses?mode=tram', 'application/json')).status).toBe(400)
    expect((await t.request('/transport/buses?mode=bus', 'application/json')).status).toBe(200)
  })

  it('/transport/trains is still the Phase 1 rail resource', async () => {
    const doc = await json<{ resource: string }>(await testApp().request('/transport/trains', 'application/json'))
    expect(doc.resource).toBe('trains')
  })

  it('Markdown of a vehicle states unknown values explicitly', async () => {
    const md = await (await testApp().request(`/transport/vehicles/${enc('hsl:22/999')}`, 'text/markdown')).text()
    expect(md).toContain('no position')
    expect(md).toContain('speed unknown')
    expect(md).toContain('Delay: unknown')
  })

  it('the request date shown in fixtures matches the Phase 1 clock', () => {
    // Guards the fixture shift: HSL and Digitraffic fixtures share one clock.
    expect(hslMeta.baseTime).toBe(new Date(meta.baseTime).toISOString())
  })
})

describe('vehicle detail', () => {
  it('lists the stops of an HSL trip, with the next stop marked and no invented schedule', async () => {
    const t = testApp()
    const list = await json<VehiclesDocument>(await t.request('/api/vehicles?mode=tram&limit=500'))
    const tram = list.data.find((v) => v.origin && v.nextStop)!
    const doc = await json<VehicleDocument>(await t.request(`/api/vehicles/${enc(tram.id)}`))
    const stops = doc.data.tripStops!
    expect(doc.data.tripStopsSource).toBe('hsl-trip-updates')
    expect(stops[0]!.stop.id).toBe(tram.origin!.id)
    expect(stops.at(-1)!.stop.id).toBe(tram.destination!.id)
    expect(stops.filter((s) => s.state === 'next').map((s) => s.stop.id)).toEqual([tram.nextStop!.id])
    expect(stops.every((s) => s.scheduledAt === null && s.delaySeconds === null)).toBe(true)
  })

  it('gives a train its Digitraffic timetable, and Markdown lists the same stops', async () => {
    const t = testApp()
    const id = `digitraffic-rail:${meta.detail.date}:${meta.detail.number}`
    const doc = await json<VehicleDocument>(await t.request(`/api/vehicles/${enc(id)}`))
    expect(doc.data.tripStopsSource).toBe('digitraffic')
    expect(doc.data.tripStops!.every((s) => s.scheduledAt !== null)).toBe(true)
    const md = await (await t.request(`/transport/vehicles/${enc(id)}`, 'text/markdown')).text()
    for (const s of doc.data.tripStops!) expect(md).toContain(`/stops/${enc(s.stop.id)}`)
  })

  it('a failing timetable is a warning, not an error', async () => {
    const f = fixtureFetch((url) => (url.pathname.startsWith('/api/v1/trains/') ? new Response('down', { status: 503 }) : undefined))
    const res = await testApp({ fetch: f }).request(`/api/vehicles/${enc(RAIL_1632)}`)
    expect(res.status).toBe(200)
    const doc = await json<VehicleDocument>(res)
    expect(doc.data.tripStops).toBeNull()
    expect(doc.warnings?.join(' ')).toMatch(/timetable of this train is unavailable/)
  })
})

describe('stops by id', () => {
  it('returns exactly the requested stops from both providers', async () => {
    const doc = await json<StopsDocument>(await testApp().request(`/api/stops?id=${enc(`${BUSY_STOP},digitraffic-rail:HKI`)}`))
    expect(doc.data.map((s) => s.id).sort()).toEqual(['digitraffic-rail:HKI', BUSY_STOP].sort())
  })
  it('does not load railway stations for HSL ids, and rejects too many ids', async () => {
    const f = fixtureFetch()
    const t = testApp({ fetch: f })
    await t.request(`/api/stops?id=${enc(BUSY_STOP)}`)
    expect(f.calls).toEqual([])
    expect((await t.request(`/api/stops?id=${Array.from({ length: 101 }, (_, i) => `hsl:${i}`).join(',')}`)).status).toBe(400)
  })
})

describe('Digitransit in /api/sources', () => {
  const row = async (t: ReturnType<typeof testApp>) => (await json<SourcesDocument>(await t.request('/api/sources'))).data.find((s) => s.id === 'digitransit.departures')!
  const board = `/api/stops/${enc(BUSY_STOP)}/departures`

  it('is idle until asked, then reports what happened, and forgets after 15 minutes', async () => {
    const f = fixtureFetch()
    const t = testApp({ fetch: f, env: ENV_WITH_DIGITRANSIT })
    expect(await row(t)).toMatchObject({ state: 'idle', fetchedAt: null })
    // Looking at the status never spends a Digitransit request.
    expect(f.calls.some((c) => c.startsWith(DIGITRANSIT_URL))).toBe(false)
    await t.request(board)
    expect(await row(t)).toMatchObject({ state: 'ok', records: 4, rejectedRecords: 1, error: null })
    t.advance(16 * 60_000)
    expect(await row(t)).toMatchObject({ state: 'idle' })
  })

  it('reports a failing Digitransit as an error, not ok', async () => {
    const f = fixtureFetch((url) => (url.href === DIGITRANSIT_URL ? new Response('nope', { status: 401 }) : undefined))
    const t = testApp({ fetch: f, env: ENV_WITH_DIGITRANSIT })
    await t.request(board)
    expect((await row(t)).state).toBe('error')
    expect((await row(t)).error).toBeTruthy()
  })
})

describe('request log', () => {
  it('records size, record count and dropped records of a complete response', async () => {
    const t = testApp()
    const res = await t.request('/api/vehicles?provider=hsl&limit=5')
    const bytes = (await res.arrayBuffer()).byteLength
    expect(t.logs[0]).toMatchObject({ bytes, records: 5, partial: false, stale: false, invalidRecords: 1 })
  })

  it('marks a response with a failed provider as partial', async () => {
    const t = testApp({ fetch: hslDown() })
    await t.request('/transport', 'text/markdown')
    expect(t.logs[0]).toMatchObject({ status: 200, partial: true, stale: false })
  })

  it('marks a partial GraphQL answer as partial, also from the cache', async () => {
    const f = fixtureFetch((url) => (url.href === DIGITRANSIT_URL ? Response.json(digitransitFixture('stop-departures-partial.json')) : undefined))
    const t = testApp({ fetch: f, env: ENV_WITH_DIGITRANSIT })
    await t.request(`/api/stops/${enc(BUSY_STOP)}/departures`)
    await t.request(`/api/stops/${enc(BUSY_STOP)}/departures`)
    expect(t.logs.map((l) => l.partial)).toEqual([true, true])
  })

  it('marks a stale response', async () => {
    let down = false
    const t = testApp({ fetch: fixtureFetch((url) => (down && url.origin === HSL_BASE_URL ? new Response('down', { status: 503 }) : undefined)) })
    await t.request('/api/vehicles?provider=hsl')
    down = true
    t.advance(25_000)
    await t.request('/api/vehicles?provider=hsl')
    expect(t.logs.at(-1)).toMatchObject({ stale: true })
  })

  it('has a size but no record facts for the app shell and errors', async () => {
    const t = testApp()
    const html = await t.request('/transport', 'text/html')
    expect(t.logs.at(-1)).toMatchObject({ bytes: (await html.arrayBuffer()).byteLength, records: null, partial: null, stale: null })
    await t.request('/api/nope')
    expect(t.logs.at(-1)).toMatchObject({ status: 404, records: null })
    expect(t.logs.at(-1)!.bytes).toBeGreaterThan(0)
  })
})
