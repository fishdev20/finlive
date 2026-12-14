/**
 * Fake upstreams for Playwright, all on one port:
 * - Digitraffic: tests/fixtures/digitraffic with every ISO timestamp shifted so
 *   the newest observation is "now". Departure dates are left untouched so
 *   train URLs stay stable.
 * - HSL GTFS-RT (/realtime/…): tests/fixtures/hsl/*.pb, decoded, shifted by the
 *   same whole-second delta and re-encoded.
 * - Digitransit (POST /routing/v2/hsl/gtfs/v1): the SYNTHETIC stop-departures
 *   fixture with serviceDay moved to today (only used when the Worker has a key).
 *
 * - /down/…: always 503, for the partial-failure tests.
 *
 *   node scripts/fixture-server.mjs [port]   (default 4599)
 */
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { graphqlVehicles } from '../tests/fixtures/graphql-vehicles.mjs'
import { shiftFeed } from './lib/gtfs-rt-shift.mjs'

const { transit_realtime: rt } = createRequire(import.meta.url)('gtfs-realtime-bindings')
const hslDir = new URL('../tests/fixtures/hsl/', import.meta.url)
const HSL_FEEDS = {
  '/realtime/vehicle-positions/v2/hsl': 'vehicle-positions.pb',
  '/realtime/trip-updates/v2/hsl': 'trip-updates.pb',
  '/realtime/service-alerts/v2/hsl': 'service-alerts.pb',
}
const hslDecoded = Object.fromEntries(
  Object.entries(HSL_FEEDS).map(([path, f]) => [path, rt.FeedMessage.toObject(rt.FeedMessage.decode(readFileSync(new URL(f, hslDir))), { longs: Number, enums: String, defaults: false })]),
)
const digitransit = JSON.parse(readFileSync(new URL('../tests/fixtures/digitransit/stop-departures.json', import.meta.url), 'utf8'))

const port = Number(process.argv[2] ?? 4599)
const dir = new URL('../tests/fixtures/digitraffic/', import.meta.url)
const meta = JSON.parse(readFileSync(new URL('meta.json', dir), 'utf8'))
const raw = (name) => readFileSync(new URL(name, dir), 'utf8')
const ISO = /"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)"/g

/** Whole seconds, so both providers' scheduled instants stay comparable (cross-provider reconciliation). */
const deltaMs = () => Math.round((Date.now() - 3_000 - Date.parse(meta.baseTime)) / 1000) * 1000

/**
 * Timetable times move by one fixed amount per run. The Worker links the two providers by exact departure
 * time, so a shift worked out per request made them differ by a second whenever a request crossed a tick.
 */
const timetableDeltaMs = deltaMs()

function shifted(name) {
  const delta = name === 'train-locations.json' ? deltaMs() : timetableDeltaMs
  return raw(name).replace(ISO, (_, iso) => `"${new Date(Date.parse(iso) + delta).toISOString()}"`)
}

const routes = {
  '/api/v1/train-locations/latest': 'train-locations.json',
  '/api/v1/live-trains': 'live-trains.json',
  '/api/v1/metadata/stations': 'stations.json',
  '/api/v1/live-trains/station/HKI': 'station-HKI.json',
  [`/api/v1/trains/${meta.detail.date}/${meta.detail.number}`]: 'train-detail.json',
}

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Helsinki' }).format(new Date())

createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x')
  const file = routes[pathname]
  // scripts/serve-partial.mjs points HSL here to simulate an outage.
  if (pathname.startsWith('/down/')) {
    res.statusCode = 503
    return res.end('down')
  }
  if (HSL_FEEDS[pathname]) {
    const feed = shiftFeed(hslDecoded[pathname], deltaMs() / 1000, timetableDeltaMs / 1000)
    res.setHeader('Content-Type', 'application/x-protobuf')
    return res.end(rt.FeedMessage.encode(rt.FeedMessage.fromObject(feed)).finish())
  }
  res.setHeader('Content-Type', 'application/json')
  if (req.method === 'POST' && pathname === '/routing/v2/hsl/gtfs/v1') {
    req.resume()
    const body = structuredClone(digitransit)
    const midnight = Date.parse(`${today()}T00:00:00Z`) / 1000 - 2 * 3600 // service day start (approx., EET)
    for (const s of body.data.stop.stoptimesWithoutPatterns) s.serviceDay = midnight
    return req.on('end', () => res.end(JSON.stringify(body)))
  }
  if (req.method === 'POST' && pathname === '/api/v2/graphql/graphql') {
    req.resume()
    const body = graphqlVehicles(JSON.parse(shifted('train-locations.json')), JSON.parse(shifted('live-trains.json')), today())
    return req.on('end', () => res.end(JSON.stringify(body)))
  }
  const one = /^\/api\/v1\/train-locations\/latest\/(\d+)$/.exec(pathname)
  if (one) return res.end(JSON.stringify(JSON.parse(shifted('train-locations.json')).filter((l) => l.trainNumber === Number(one[1]))))
  if (file) return res.end(shifted(file))
  if (pathname.startsWith('/api/v1/trains/') || pathname.startsWith('/api/v1/live-trains/station/')) return res.end('[]')
  res.statusCode = 404
  res.end('{"error":"not found"}')
}).listen(port, '127.0.0.1', () => console.log(`fixture server on http://127.0.0.1:${port}`))
