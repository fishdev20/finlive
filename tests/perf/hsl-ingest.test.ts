/// <reference types="node" />
/**
 * Opt-in HSL ingest benchmark (`pnpm snapshots && pnpm bench:ingest`).
 *
 * Runs the Worker's real HSL code on saved live GTFS-RT snapshots and prints
 * cold and median wall time per step on this machine (Node, not workerd; the
 * Workers CPU limit is measured differently, so treat these as indications).
 * Also reports the cross-provider reconciliation result for the commuter
 * trains in the same snapshot pair. Prints numbers; asserts only sanity.
 */
import { gzipSync } from 'node:zlib'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseServiceAlerts, parseStopTimes, parseTripSummaries, parseVehiclePositions } from '../../worker/providers/hsl/gtfs-rt'
import { toTransitVehicle, tripKey } from '../../worker/providers/hsl/adapter'

const dir = process.env.PERF_SNAPSHOTS ?? '.snapshots'
const files = ['hsl-vehicle-positions.pb', 'hsl-trip-updates.pb', 'hsl-service-alerts.pb']
const ready = process.env.PERF === '1' && files.every((f) => existsSync(`${dir}/${f}`))

function time<T>(fn: () => T, runs = 25) {
  const t0 = performance.now()
  const value = fn()
  const cold = performance.now() - t0
  const samples: number[] = []
  for (let i = 0; i < runs; i++) {
    const s = performance.now()
    fn()
    samples.push(performance.now() - s)
  }
  samples.sort((a, b) => a - b)
  return { value, coldMs: +cold.toFixed(2), medianMs: +samples[Math.floor(runs / 2)]!.toFixed(2), p90Ms: +samples[Math.floor(runs * 0.9)]!.toFixed(2) }
}

describe.skipIf(!ready)('HSL ingest on live snapshots', () => {
  it('measures decode, normalization and the single-stop scan', () => {
    const vp = new Uint8Array(readFileSync(`${dir}/hsl-vehicle-positions.pb`))
    const tu = new Uint8Array(readFileSync(`${dir}/hsl-trip-updates.pb`))
    const sa = new Uint8Array(readFileSync(`${dir}/hsl-service-alerts.pb`))

    const positions = time(() => parseVehiclePositions(vp))
    const summaries = time(() => parseTripSummaries(tu))
    const alerts = time(() => parseServiceAlerts(sa))
    const byKey = new Map(summaries.value.items.map((t) => [tripKey(t), t]))
    const now = (positions.value.header.timestamp ?? Date.now() / 1000) * 1000
    const fetchedAt = new Date(now).toISOString()
    const normalize = time(() => positions.value.items.map((r) => toTransitVehicle(r, byKey.get(tripKey(r)) ?? null, fetchedAt, now)))
    const busiest = summaries.value.items[0]?.firstStopId ?? '1020453'
    const stopScan = time(() => parseStopTimes(tu, [busiest]))

    const vehicles = normalize.value
    const result = {
      bytes: { vehiclePositions: vp.length, tripUpdates: tu.length, serviceAlerts: sa.length },
      records: {
        vehicles: positions.value.items.length,
        rejectedVehicles: positions.value.rejected,
        trips: summaries.value.items.length,
        alerts: alerts.value.items.length,
        joinedToTrip: positions.value.items.filter((r) => byKey.has(tripKey(r))).length,
        positioned: vehicles.filter((v) => v.latitude !== null).length,
        withHeading: vehicles.filter((v) => v.headingDegrees !== null).length,
        withSpeed: vehicles.filter((v) => v.speedKmh !== null).length,
        withOccupancy: vehicles.filter((v) => v.occupancy !== null).length,
        withDelay: vehicles.filter((v) => v.delaySeconds !== null).length,
        modeUnknown: vehicles.filter((v) => v.mode === null).length,
      },
      timing: {
        decodeVehiclePositions: { coldMs: positions.coldMs, medianMs: positions.medianMs, p90Ms: positions.p90Ms },
        tripSummaries: { coldMs: summaries.coldMs, medianMs: summaries.medianMs, p90Ms: summaries.p90Ms },
        serviceAlerts: { coldMs: alerts.coldMs, medianMs: alerts.medianMs },
        normalizeVehicles: { coldMs: normalize.coldMs, medianMs: normalize.medianMs },
        singleStopScan: { stop: busiest, coldMs: stopScan.coldMs, medianMs: stopScan.medianMs, entries: stopScan.value.items.length },
      },
    }
    console.log('HSL_INGEST ' + JSON.stringify(result, null, 1))
    expect(result.records.vehicles).toBeGreaterThan(0)
    expect(result.records.withDelay).toBe(0)
  })

  it.skipIf(!existsSync(`${dir}/vehicles-graphql.json`))('reconciles commuter trains across providers (Worker service path)', async () => {
    const { createServices } = await import('../../worker/services')
    const { MemoryCacheStore } = await import('../../worker/cache/cache')
    const stations = readFileSync('tests/fixtures/digitraffic/stations.json', 'utf8')
    const pb = (f: string) => new Response(new Uint8Array(readFileSync(`${dir}/${f}`)))
    const fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      if (url.host === 'hsl.test') return pb(url.pathname.includes('vehicle-positions') ? 'hsl-vehicle-positions.pb' : url.pathname.includes('trip-updates') ? 'hsl-trip-updates.pb' : 'hsl-service-alerts.pb')
      if (url.pathname.endsWith('/graphql')) return new Response(readFileSync(`${dir}/vehicles-graphql.json`, 'utf8'), { headers: { 'Content-Type': 'application/json' } })
      if (url.pathname.endsWith('/metadata/stations')) return new Response(stations, { headers: { 'Content-Type': 'application/json' } })
      return new Response('[]', { headers: { 'Content-Type': 'application/json' } })
    }) as typeof globalThis.fetch
    const header = parseVehiclePositions(new Uint8Array(readFileSync(`${dir}/hsl-vehicle-positions.pb`))).header
    const now = ((header.timestamp ?? Date.now() / 1000) + 5) * 1000
    const s = createServices({ baseUrl: 'https://dt.test/api/v1', user: 'finlive/perf', hslRealtimeBaseUrl: 'https://hsl.test' }, { fetch, now: () => now, store: new MemoryCacheStore({ now: () => now }) })
    const t0 = performance.now()
    const r = await s.transport.vehicles()
    const ms = performance.now() - t0
    const hslTrains = r.vehicles.filter((v) => v.mode === 'train' && v.providers.some((p) => p.provider === 'hsl')).length
    const merged = r.vehicles.filter((v) => v.identity === 'merged')
    const distances = merged.map((v) => Number(/positions (\d+) m apart/.exec(v.identityNote ?? '')?.[1])).filter(Number.isFinite).sort((a, b) => a - b)
    console.log(
      'HSL_RECONCILE ' +
        JSON.stringify({
          unifiedVehicles: r.vehicles.length,
          hslTrainRecords: hslTrains,
          identity: r.identity,
          medianMergedDistanceM: distances.length ? distances[Math.floor(distances.length / 2)] : null,
          warnings: r.warnings,
          coldServiceMs: +ms.toFixed(1),
          // The vehicle array alone, as the explorer's limit=2000 response carries it (envelope not included).
          vehiclesJsonBytes: Buffer.byteLength(JSON.stringify(r.vehicles)),
          vehiclesJsonGzipBytes: gzipSync(JSON.stringify(r.vehicles)).length,
        }),
    )
    expect(r.vehicles.length).toBeGreaterThan(0)
  })

  it.skipIf(!existsSync(`${dir}/vehicles-graphql.json`))('measures whole Phase 2 requests through the app (process CPU, median of 7)', { timeout: 120_000 }, async () => {
    const { createApp } = await import('../../worker/app')
    const { MemoryCacheStore } = await import('../../worker/cache/cache')
    const stations = readFileSync('tests/fixtures/digitraffic/stations.json', 'utf8')
    const gql = readFileSync(`${dir}/vehicles-graphql.json`, 'utf8')
    const pbs = Object.fromEntries(files.map((f) => [f, new Uint8Array(readFileSync(`${dir}/${f}`))]))
    const upstream = (async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      const json = (t: string) => new Response(t, { headers: { 'Content-Type': 'application/json' } })
      if (url.host === 'hsl.test') {
        const f = url.pathname.includes('vehicle-positions') ? files[0]! : url.pathname.includes('trip-updates') ? files[1]! : files[2]!
        return new Response(pbs[f])
      }
      if (url.pathname.endsWith('/graphql')) return json(gql)
      if (url.pathname.endsWith('/metadata/stations')) return json(stations)
      return json('[]')
    }) as typeof globalThis.fetch
    const env = { DIGITRAFFIC_BASE_URL: 'https://rata.digitraffic.fi/api/v1', DIGITRAFFIC_USER: 'finlive/bench', HSL_REALTIME_BASE_URL: 'https://hsl.test' }
    const appFor = () => createApp({ fetch: upstream, store: new MemoryCacheStore(), log: () => {} })
    const request = (app: ReturnType<typeof createApp>, path: string, accept = 'application/json') =>
      Promise.resolve(app.request(path, { headers: { Accept: accept } }, env)).then((r) => r.text())
    const RUNS = 7
    const median = (xs: number[]) => +[...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!.toFixed(1)
    async function measure(fn: () => Promise<unknown>, setup?: () => Promise<void>) {
      const cpu: number[] = []
      const wall: number[] = []
      for (let i = 0; i < RUNS; i++) {
        await setup?.()
        const c0 = process.cpuUsage()
        const t0 = performance.now()
        await fn()
        wall.push(performance.now() - t0)
        const c = process.cpuUsage(c0)
        cpu.push((c.user + c.system) / 1000)
      }
      return { cpuMs: median(cpu), wallMs: median(wall) }
    }
    let app = appFor()
    // As in the Phase 1 benchmark, station metadata (24 h TTL) is warmed first; the realtime snapshots start cold.
    const fresh = async () => {
      app = appFor()
      await request(app, '/api/stations?limit=1')
    }
    const out: Record<string, unknown> = {}
    for (const [label, path, accept] of [
      ['/api/vehicles?limit=2000', '/api/vehicles?limit=2000', 'application/json'],
      ['/transport (Markdown)', '/transport', 'text/markdown'],
      ['/api/disruptions', '/api/disruptions', 'application/json'],
      ['/api/stops/hsl:1113131/departures', '/api/stops/hsl%3A1113131/departures', 'application/json'],
    ] as const) {
      out[`cold ${label}`] = await measure(() => request(app, path, accept), fresh)
      await request(app, path, accept)
      out[`warm ${label}`] = await measure(() => request(app, path, accept))
    }
    console.log('HSL_REQUESTS ' + JSON.stringify({ note: 'Local Node process CPU; not Workers CPU. Median of 7.', ...out }, null, 1))
  })
})
