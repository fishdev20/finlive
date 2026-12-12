import { createApp } from '../worker/app'
import type { RequestLogEntry } from '../worker/observability/log'
import { MemoryCacheStore } from '../worker/cache/cache'
import { helsinkiDate } from '../worker/services/railway-service'
import { graphqlVehicles } from './fixtures/graphql-vehicles.mjs'
import { digitransitFixture, hslFixture } from './hsl-fixtures'

const FIXTURES = import.meta.glob<unknown>('./fixtures/digitraffic/*.json', { eager: true, import: 'default' })
export const fixture = <T = unknown>(name: string): T => {
  const data = FIXTURES[`./fixtures/digitraffic/${name}`]
  if (data === undefined) throw new Error(`Unknown fixture ${name}`)
  // Deep copy so tests can mutate freely.
  return structuredClone(data) as T
}

export const meta = fixture<{
  baseTime: string
  detail: { date: string; number: number }
  notDeparted: number
  cancelled: number | null
  orphan: number
}>('meta.json')

/** Fixed clock: a few seconds after the newest fixture observation. */
export const NOW = Date.parse(meta.baseTime) + 5_000

export const BASE_URL = 'https://dt.test/api/v1'
export const HSL_BASE_URL = 'https://hsl.test'
export const DIGITRANSIT_URL = 'https://digitransit.test/routing/v2/hsl/gtfs/v1'
/** No Digitransit key by default: departures fall back to HSL trip updates. */
export const ENV: Record<string, string> = {
  DIGITRAFFIC_BASE_URL: BASE_URL,
  DIGITRAFFIC_USER: 'finlive/test',
  HSL_REALTIME_BASE_URL: HSL_BASE_URL,
  DIGITRANSIT_URL,
}
export const ENV_WITH_DIGITRANSIT = { ...ENV, DIGITRANSIT_SUBSCRIPTION_KEY: 'test-key-not-real' }

const protobuf = (bytes: Uint8Array) => new Response(bytes, { headers: { 'Content-Type': 'application/x-protobuf' } })

export type Route = (url: URL) => Response | Promise<Response> | undefined

/** Fake Digitraffic, HSL realtime and Digitransit: serves fixtures by path; `override` can replace any route. */
export function fixtureFetch(override?: Route) {
  const calls: string[] = []
  const headers: Array<{ url: string; headers: Headers }> = []
  const fn = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    calls.push(url.host === 'dt.test' ? url.pathname + url.search : url.origin + url.pathname + url.search)
    headers.push({ url: url.href, headers: new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)) })
    const custom = await override?.(url)
    if (custom) return custom
    if (url.origin === HSL_BASE_URL) {
      if (url.pathname === '/realtime/vehicle-positions/v2/hsl') return protobuf(hslFixture('vehicle-positions.pb'))
      if (url.pathname === '/realtime/trip-updates/v2/hsl') return protobuf(hslFixture('trip-updates.pb'))
      if (url.pathname === '/realtime/service-alerts/v2/hsl') return protobuf(hslFixture('service-alerts.pb'))
      return new Response('not found', { status: 404 })
    }
    if (url.href === DIGITRANSIT_URL) return Response.json(digitransitFixture('stop-departures.json'))
    if (url.pathname === '/api/v2/graphql/graphql' && init?.method === 'POST') {
      return Response.json(graphqlVehicles(fixture('train-locations.json'), fixture('live-trains.json'), helsinkiDate(NOW)))
    }
    const p = url.pathname.replace('/api/v1', '')
    const json = (name: string) => Response.json(fixture(name))
    const one = /^\/train-locations\/latest\/(\d+)$/.exec(p)
    if (one) return Response.json(fixture<{ trainNumber: number }[]>('train-locations.json').filter((l) => l.trainNumber === Number(one[1])))
    if (p === '/train-locations/latest') return json('train-locations.json')
    if (p === '/live-trains') return json('live-trains.json')
    if (p === '/metadata/stations') return json('stations.json')
    if (p === '/live-trains/station/HKI') return json('station-HKI.json')
    if (p.startsWith('/live-trains/station/')) return Response.json([])
    if (p === `/trains/${meta.detail.date}/${meta.detail.number}`) return json('train-detail.json')
    if (p.startsWith('/trains/')) return Response.json([])
    return new Response('not found', { status: 404 })
  }
  return Object.assign(fn as typeof fetch, { calls, headers })
}

export function testApp(opts: { fetch?: typeof fetch; now?: () => number; store?: MemoryCacheStore; env?: Record<string, string>; assets?: (path: string) => Promise<Response> } = {}) {
  let now = NOW
  const clock = opts.now ?? (() => now)
  const store = opts.store ?? new MemoryCacheStore({ now: clock })
  const fetch = opts.fetch ?? fixtureFetch()
  const logs: RequestLogEntry[] = []
  const app = createApp({ fetch, now: clock, store, assets: opts.assets, log: (e) => logs.push(e), client: { maxRetries: 1, timeoutMs: 500, sleep: async () => {} } })
  const env = opts.env ?? ENV
  const request = (path: string, accept?: string) =>
    app.request(path, accept === undefined ? {} : { headers: { Accept: accept } }, env)
  return { app, request, store, logs, advance: (ms: number) => (now += ms) }
}
