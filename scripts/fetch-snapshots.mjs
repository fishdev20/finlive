/**
 * Saves a near-simultaneous pair of live Digitraffic snapshots for the opt-in
 * benchmarks and the GraphQL/REST parity check:
 *
 *   node scripts/fetch-snapshots.mjs [dir]   (default .snapshots/)
 *
 * Writes live-trains.json (REST, full timetables), train-locations.json (REST)
 * and vehicles-graphql.json (the Worker's reduced GraphQL query), the three
 * HSL GTFS Realtime feeds (hsl-vehicle-positions.pb, hsl-trip-updates.pb,
 * hsl-service-alerts.pb; public, no key), plus meta.json with fetch times and
 * wire/decoded sizes. Public API only; the
 * client identifies itself with the same generic Digitraffic-User as the Worker.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { vehiclesQuery } from '../worker/providers/digitraffic/graphql.ts'

const dir = process.argv[2] ?? '.snapshots'
mkdirSync(dir, { recursive: true })
const headers = { 'Digitraffic-User': 'finlive/0.1', 'Accept-Encoding': 'gzip', Accept: 'application/json' }
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Helsinki' }).format(new Date())

async function save(name, url, init = {}, base = headers) {
  const t0 = performance.now()
  const res = await fetch(url, { ...init, headers: { ...base, ...init.headers } })
  const body = Buffer.from(await res.arrayBuffer())
  const ms = Math.round(performance.now() - t0)
  if (!res.ok) throw new Error(`${url} → ${res.status}`)
  writeFileSync(`${dir}/${name}`, body)
  return { name, url, status: res.status, ms, decodedBytes: body.length, gzipBytesApprox: gzipSync(body).length, fetchedAt: new Date().toISOString() }
}
/** HSL feeds: same generic client name as the Worker, nothing that identifies the person running it. */
const HSL_HEADERS = { Accept: 'application/x-protobuf', 'User-Agent': 'finlive/0.1' }

const files = await Promise.all([
  save('live-trains.json', 'https://rata.digitraffic.fi/api/v1/live-trains'),
  save('train-locations.json', 'https://rata.digitraffic.fi/api/v1/train-locations/latest'),
  save('vehicles-graphql.json', 'https://rata.digitraffic.fi/api/v2/graphql/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: vehiclesQuery(today) }),
  }),
  save('hsl-vehicle-positions.pb', 'https://realtime.hsl.fi/realtime/vehicle-positions/v2/hsl', {}, HSL_HEADERS),
  save('hsl-trip-updates.pb', 'https://realtime.hsl.fi/realtime/trip-updates/v2/hsl', {}, HSL_HEADERS),
  save('hsl-service-alerts.pb', 'https://realtime.hsl.fi/realtime/service-alerts/v2/hsl', {}, HSL_HEADERS),
])
writeFileSync(`${dir}/meta.json`, JSON.stringify({ today, files }, null, 2))
console.table(files.map(({ name, status, ms, decodedBytes, gzipBytesApprox }) => ({ name, status, ms, decodedBytes, gzipBytesApprox })))
