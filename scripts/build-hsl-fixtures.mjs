/**
 * Builds the deterministic HSL test fixtures from live GTFS-RT snapshots.
 *
 *   node scripts/build-hsl-fixtures.mjs <dir with vehicle-positions.pb, trip-updates.pb, service-alerts.pb>
 *
 * - Real records: a trimmed selection from the live feeds, covering every mode
 *   (bus, tram, metro, commuter train, ferry) plus the trips through one busy
 *   stop, re-encoded with gtfs-realtime-bindings.
 * - Time: every timestamp, and each trip's start date/time, is moved onto the
 *   Phase 1 Digitraffic fixture clock (tests/fixtures/digitraffic/meta.json
 *   baseTime) so both providers describe the same moment.
 * - Synthetic records, marked in meta.json, reproduce cases the tests need:
 *   a commuter-train duplicate of Digitraffic fixture train 1632, an invalid
 *   longitude (seen live: 250.011), a vehicle without position, an entity
 *   without vehicle id (must be rejected), an unknown route, a zero bearing,
 *   and an alert whose text contains Markdown/HTML that must be escaped.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { transit_realtime: rt } = require('gtfs-realtime-bindings')
const src = process.argv[2]
if (!src) throw new Error('usage: build-hsl-fixtures.mjs <snapshot dir>')
const ROOT = new URL('..', import.meta.url).pathname
const OUT = join(ROOT, 'tests/fixtures/hsl')
const dtMeta = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/digitraffic/meta.json'), 'utf8'))
const dtLocations = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/digitraffic/train-locations.json'), 'utf8'))
const dtTrains = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/digitraffic/live-trains.json'), 'utf8'))

const decode = (f) => rt.FeedMessage.toObject(rt.FeedMessage.decode(readFileSync(join(src, f))), { longs: Number, enums: String, defaults: false })
const encode = (obj) => rt.FeedMessage.encode(rt.FeedMessage.fromObject(obj)).finish()
const vp = decode('vehicle-positions.pb')
const tu = decode('trip-updates.pb')
const sa = decode('service-alerts.pb')

const base = Math.floor(Date.parse(dtMeta.baseTime) / 1000)
const delta = base - vp.header.timestamp
const shift = (s) => (typeof s === 'number' ? s + delta : s)

// GTFS service day: times count from "noon minus 12 h" local, which handles DST days.
const tz = 'Europe/Helsinki'
function offsetMinutes(utcMs) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]))
  return (Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - utcMs) / 60000
}
function serviceDayStart(yyyymmdd) {
  const y = +yyyymmdd.slice(0, 4), m = +yyyymmdd.slice(4, 6), d = +yyyymmdd.slice(6, 8)
  const noonUtcGuess = Date.UTC(y, m - 1, d, 12)
  const noon = noonUtcGuess - offsetMinutes(noonUtcGuess) * 60000
  return noon - 12 * 3600_000
}
const tripInstant = (date, time) => {
  const [h, mi, s] = time.split(':').map(Number)
  return serviceDayStart(date) + ((h * 60 + mi) * 60 + s) * 1000
}
function localDate(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)).replace(/-/g, '')
}
function toTrip(ms) {
  const date = localDate(ms)
  const secs = Math.round((ms - serviceDayStart(date)) / 1000)
  const hh = String(Math.floor(secs / 3600)).padStart(2, '0'), mm = String(Math.floor((secs % 3600) / 60)).padStart(2, '0'), ss = String(secs % 60).padStart(2, '0')
  return { startDate: date, startTime: `${hh}:${mm}:${ss}` }
}
function shiftTrip(t) {
  if (!t?.startDate || !t?.startTime) return t
  return { ...t, ...toTrip(tripInstant(t.startDate, t.startTime) + delta * 1000) }
}
const key = (t) => [t.routeId, t.directionId, t.startDate, t.startTime].join('|')

// ---- select real vehicles ----------------------------------------------------------------------
const quota = { 12: 3, 17: 3, 18: 4, 22: 4, 36: 1, 40: 5, 50: 2, 54: 1, 60: 1, 90: 3 }
const picked = []
for (const e of vp.entity) {
  const op = e.vehicle?.vehicle?.id?.split('/')[0]
  if (!op || !quota[op] || !e.vehicle.trip?.startDate) continue
  quota[op]--
  picked.push(e)
}
const vehicleKeys = new Set(picked.map((e) => key(e.vehicle.trip)))

// Busiest stop among the selected trips' trip updates, and up to 15 trips through it.
const stopCount = new Map()
for (const e of tu.entity) for (const s of e.tripUpdate?.stopTimeUpdate ?? []) stopCount.set(s.stopId, (stopCount.get(s.stopId) ?? 0) + 1)
const busyStop = [...stopCount].sort((a, b) => b[1] - a[1])[0][0]
const throughStop = tu.entity.filter((e) => (e.tripUpdate?.stopTimeUpdate ?? []).some((s) => s.stopId === busyStop)).slice(0, 15)
const tuPicked = [...new Map([...tu.entity.filter((e) => vehicleKeys.has(key(e.tripUpdate.trip))), ...throughStop].map((e) => [e.id, e])).values()]

// ---- shift time --------------------------------------------------------------------------------
const vehicles = picked.map((e) => ({
  ...e,
  vehicle: { ...e.vehicle, timestamp: shift(e.vehicle.timestamp), trip: shiftTrip(e.vehicle.trip) },
}))
const trips = tuPicked.map((e) => ({
  ...e,
  tripUpdate: {
    ...e.tripUpdate,
    timestamp: shift(e.tripUpdate.timestamp),
    trip: shiftTrip(e.tripUpdate.trip),
    stopTimeUpdate: (e.tripUpdate.stopTimeUpdate ?? []).map((s) => ({
      ...s,
      ...(s.arrival ? { arrival: { ...s.arrival, time: shift(s.arrival.time) } } : {}),
      ...(s.departure ? { departure: { ...s.departure, time: shift(s.departure.time) } } : {}),
    })),
  },
}))
const alerts = sa.entity.map((e) => ({
  ...e,
  alert: { ...e.alert, activePeriod: (e.alert.activePeriod ?? []).map((p) => ({ ...(p.start ? { start: shift(p.start) } : {}), ...(p.end ? { end: shift(p.end) } : {}) })) },
}))

// ---- synthetic cases ---------------------------------------------------------------------------
const synthetic = []
const add = (list, entity, why) => {
  list.push(entity)
  synthetic.push({ id: entity.id, why })
}
// 1. Duplicate of Digitraffic train 1632 (line H): same line letter, same scheduled origin departure, ~30 m away.
const t1632 = dtTrains.find((t) => t.trainNumber === 1632)
const firstRow = [...t1632.timeTableRows].sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime))[0]
const l1632 = dtLocations.find((l) => l.trainNumber === 1632)
const dupTrip = { routeId: '3001H', directionId: 0, scheduleRelationship: 'SCHEDULED', ...toTrip(Date.parse(firstRow.scheduledTime)) }
add(vehicles, {
  id: 'vehicle_position_90/1099',
  vehicle: {
    trip: dupTrip,
    position: { latitude: l1632.location.coordinates[1] + 0.00025, longitude: l1632.location.coordinates[0], bearing: 92, speed: 22.5 },
    currentStatus: 'IN_TRANSIT_TO',
    timestamp: base - 1,
    stopId: '1020502',
    vehicle: { id: '90/1099' },
  },
}, 'commuter train duplicate of Digitraffic 1632 (line H, same scheduled origin departure, ~28 m apart)')
// 2. Invalid longitude, as observed live on 2026-12-12 (90/2005 reported 250.011).
add(vehicles, {
  id: 'vehicle_position_90/2005',
  vehicle: { trip: { ...dupTrip, routeId: '3001K', startTime: '21:05:00' }, position: { latitude: 60.251, longitude: 250.011, bearing: 10, speed: 12 }, timestamp: base - 2, vehicle: { id: '90/2005' } },
}, 'invalid longitude 250.011 (position must be dropped, vehicle kept)')
// 3. No position at all.
add(vehicles, {
  id: 'vehicle_position_22/999',
  vehicle: { trip: { ...vehicles.find((v) => v.vehicle.vehicle.id.startsWith('22/')).vehicle.trip }, timestamp: base - 3, vehicle: { id: '22/999' } },
}, 'vehicle without position')
// 4. No vehicle descriptor: no identity, must be rejected.
add(vehicles, { id: 'vehicle_position_orphan', vehicle: { position: { latitude: 60.17, longitude: 24.94 }, timestamp: base - 1 } }, 'no vehicle id (rejected)')
// 5. Route not in the static index: mode unknown.
add(vehicles, {
  id: 'vehicle_position_18/998',
  vehicle: { trip: { routeId: '9999X', directionId: 0, startDate: localDate(base * 1000), startTime: '21:00:00' }, position: { latitude: 60.2, longitude: 24.9, bearing: 180, speed: 8 }, timestamp: base - 1, vehicle: { id: '18/998' } },
}, 'route 9999X not in static index (mode null)')
// 6. Zero bearing while standing still: indistinguishable from "not set".
add(vehicles, {
  id: 'vehicle_position_12/997',
  vehicle: { trip: { ...vehicles.find((v) => v.vehicle.vehicle.id.startsWith('12/')).vehicle.trip }, position: { latitude: 60.21, longitude: 25.08, bearing: 0, speed: 0 }, timestamp: base - 1, vehicle: { id: '12/997' } },
}, 'bearing 0 with speed 0 (heading unknown, speed 0 km/h is a real reading)')
// 7. Alert text with Markdown/HTML control characters.
add(alerts, {
  id: 'synthetic-escape',
  alert: {
    activePeriod: [{ start: base - 3600, end: base + 3600 }],
    informedEntity: [{ routeId: '1001' }, { stopId: busyStop }],
    cause: 'CONSTRUCTION',
    effect: 'DETOUR',
    severityLevel: 'WARNING',
    headerText: { translation: [{ text: 'Detour | *Kamppi* <b>closed</b> [click](javascript:alert(1))', language: 'en' }, { text: 'Poikkeusreitti | *Kamppi*', language: 'fi' }] },
    descriptionText: { translation: [{ text: 'Line 1\n# not a heading\n- not a list', language: 'en' }] },
  },
}, 'alert text with Markdown/HTML that renderers must escape')
// 8. Expired alert.
add(alerts, {
  id: 'synthetic-expired',
  alert: { activePeriod: [{ start: base - 7200, end: base - 3600 }], informedEntity: [{ routeId: '31M1' }], cause: 'MAINTENANCE', effect: 'REDUCED_SERVICE', severityLevel: 'INFO', headerText: { translation: [{ text: 'Ended maintenance', language: 'en' }] } },
}, 'alert whose only active period has ended')

mkdirSync(OUT, { recursive: true })
const header = (h) => ({ gtfsRealtimeVersion: '2.0', incrementality: 'FULL_DATASET', timestamp: shift(h.timestamp) })
writeFileSync(join(OUT, 'vehicle-positions.pb'), encode({ header: header(vp.header), entity: vehicles }))
writeFileSync(join(OUT, 'trip-updates.pb'), encode({ header: header(tu.header), entity: trips }))
writeFileSync(join(OUT, 'service-alerts.pb'), encode({ header: header(sa.header), entity: alerts }))
const meta = {
  capturedAt: new Date(vp.header.timestamp * 1000).toISOString(),
  baseTime: dtMeta.baseTime,
  shiftSeconds: delta,
  busyStop,
  vehicles: vehicles.length,
  trips: trips.length,
  alerts: alerts.length,
  duplicate: { hsl: '90/1099', digitraffic: { date: t1632.departureDate, number: 1632 } },
  synthetic,
}
writeFileSync(join(OUT, 'meta.json'), JSON.stringify(meta, null, 1) + '\n')
console.log(JSON.stringify({ ...meta, synthetic: synthetic.length }))
