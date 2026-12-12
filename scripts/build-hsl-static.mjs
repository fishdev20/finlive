/**
 * Builds FinLive's static HSL metadata from the official HSL GTFS feed.
 *
 *   node scripts/build-hsl-static.mjs [path/to/hsl.zip]
 *
 * Without an argument it downloads https://infopalvelut.storage.hsldev.com/gtfs/hsl.zip
 * (~90 MB) into a temporary folder. Needs the `unzip` command.
 *
 * Outputs (committed):
 * - worker/providers/hsl/static-index.json — every route (id, names, GTFS
 *   route_type) and stop (id, code, name, position, vehicle type, parent,
 *   platform, served routes). Bundled into the Worker so mode, names and
 *   coordinates need no runtime request.
 * - public/data/hsl/routes/{routeId}.json — per route, its main patterns:
 *   direction, headsign, trip count, stop sequence and the provider's shape
 *   (shapes.txt) simplified to 4 m. Loaded lazily, one file per route.
 *
 * Pattern selection: trips are grouped by (route, direction, shape). Per
 * route and direction the groups are ranked by trip count; a group is kept
 * when it has at least 10% of the busiest group's trips, at most 4 per
 * direction. Rare variants (depot runs, school trips) are dropped.
 */
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdirSync, rmSync, writeFileSync, existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { simplifyLine } from '../shared/geo.ts'

const GTFS_URL = 'https://infopalvelut.storage.hsldev.com/gtfs/hsl.zip'
const ROOT = new URL('..', import.meta.url).pathname
const INDEX_OUT = join(ROOT, 'worker/providers/hsl/static-index.json')
const ROUTES_DIR = join(ROOT, 'public/data/hsl/routes')

/** Splits one CSV line; handles quoted fields with commas and doubled quotes (no embedded newlines in HSL GTFS). */
function splitCsv(line) {
  const out = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"'
          i++
        } else q = false
      } else cur += ch
    } else if (ch === '"') q = true
    else if (ch === ',') {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out
}

/** Streams the lines of one file inside the zip. */
async function* lines(zip, file) {
  const child = spawn('unzip', ['-p', zip, file])
  const rl = createInterface({ input: child.stdout, crlfDelay: Infinity })
  let first = true
  for await (const raw of rl) {
    const line = first ? raw.replace(/^﻿/, '') : raw
    first = false
    if (line) yield line
  }
}

/** Parses a whole (small) CSV file into objects. */
async function table(zip, file, keep = () => true) {
  const rows = []
  let header = null
  for await (const line of lines(zip, file)) {
    const cells = splitCsv(line)
    if (!header) {
      header = cells.map((h) => h.trim())
      continue
    }
    const row = Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? '').trim()]))
    if (keep(row)) rows.push(row)
  }
  return rows
}

async function download() {
  const dir = mkdtempSync(join(tmpdir(), 'finlive-gtfs-'))
  const file = join(dir, 'hsl.zip')
  console.log(`downloading ${GTFS_URL}`)
  const res = await fetch(GTFS_URL, { headers: { 'User-Agent': 'finlive/0.1' } })
  if (!res.ok) throw new Error(`GTFS download failed: ${res.status}`)
  writeFileSync(file, new Uint8Array(await res.arrayBuffer()))
  return file
}

const round5 = (n) => Math.round(n * 1e5) / 1e5

async function main() {
  const zip = process.argv[2] ?? (await download())
  if (!existsSync(zip)) throw new Error(`no such file: ${zip}`)
  const t0 = Date.now()

  const feedInfo = (await table(zip, 'feed_info.txt'))[0] ?? {}
  const routes = await table(zip, 'routes.txt')
  const stops = await table(zip, 'stops.txt')
  console.log(`routes ${routes.length}, stops ${stops.length}`)

  // Group trips by (route, direction, shape).
  const groups = new Map()
  for (const t of await table(zip, 'trips.txt')) {
    const key = `${t.route_id}\u0000${t.direction_id}\u0000${t.shape_id}`
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { routeId: t.route_id, directionId: Number(t.direction_id), shapeId: t.shape_id, trips: 0, headsigns: new Map(), sampleTrip: t.trip_id }))
    g.trips++
    g.headsigns.set(t.trip_headsign, (g.headsigns.get(t.trip_headsign) ?? 0) + 1)
  }

  // Keep the main patterns per route and direction.
  const byRouteDir = new Map()
  for (const g of groups.values()) {
    const k = `${g.routeId}\u0000${g.directionId}`
    byRouteDir.set(k, [...(byRouteDir.get(k) ?? []), g])
  }
  const patterns = []
  for (const list of byRouteDir.values()) {
    list.sort((a, b) => b.trips - a.trips || a.shapeId.localeCompare(b.shapeId))
    const max = list[0].trips
    patterns.push(...list.filter((g) => g.trips >= max * 0.1).slice(0, 4))
  }
  const sampleTrips = new Map(patterns.map((p) => [p.sampleTrip, p]))
  const shapeIds = new Set(patterns.map((p) => p.shapeId))
  console.log(`patterns kept ${patterns.length} of ${groups.size}`)

  // Stop sequences of the sample trips (stop_times is >1 GB: match on the leading trip_id only).
  const seqs = new Map()
  for await (const line of lines(zip, 'stop_times.txt')) {
    const tripId = line.slice(0, line.indexOf(','))
    if (!sampleTrips.has(tripId)) continue
    const c = splitCsv(line)
    const list = seqs.get(tripId) ?? []
    list.push([Number(c[4]), c[3]])
    seqs.set(tripId, list)
  }

  // Shapes of the kept patterns.
  const shapes = new Map()
  for await (const line of lines(zip, 'shapes.txt')) {
    const c = splitCsv(line)
    if (!shapeIds.has(c[0])) continue
    const list = shapes.get(c[0]) ?? []
    list.push([Number(c[3]), Number(c[2]), Number(c[1])])
    shapes.set(c[0], list)
  }

  // Per-route assets.
  rmSync(ROUTES_DIR, { recursive: true, force: true })
  mkdirSync(ROUTES_DIR, { recursive: true })
  const stopRoutes = new Map()
  let assetBytes = 0
  let points = 0
  for (const r of routes) {
    const mine = patterns.filter((p) => p.routeId === r.route_id).sort((a, b) => a.directionId - b.directionId || b.trips - a.trips)
    const out = {
      id: r.route_id,
      shortName: r.route_short_name,
      longName: r.route_long_name,
      routeType: Number(r.route_type),
      patterns: mine.map((p) => {
        const stopIds = (seqs.get(p.sampleTrip) ?? []).sort((a, b) => a[0] - b[0]).map((s) => s[1])
        for (const s of stopIds) stopRoutes.set(s, new Set([...(stopRoutes.get(s) ?? []), r.route_id]))
        const raw = (shapes.get(p.shapeId) ?? []).sort((a, b) => a[0] - b[0]).map((s) => [s[1], s[2]])
        const coordinates = simplifyLine(raw, 4).map(([lon, lat]) => [round5(lon), round5(lat)])
        points += coordinates.length
        const headsign = [...p.headsigns].sort((a, b) => b[1] - a[1])[0]?.[0] || null
        return { id: p.shapeId, directionId: p.directionId, headsign, trips: p.trips, stops: stopIds, coordinates }
      }),
    }
    const json = JSON.stringify(out)
    assetBytes += json.length
    writeFileSync(join(ROUTES_DIR, `${encodeURIComponent(r.route_id)}.json`), json)
  }

  // Bundled index: compact positional arrays (keys documented in worker/providers/hsl/static.ts).
  const routeIndex = new Map(routes.map((r, i) => [r.route_id, i]))
  const index = {
    source: GTFS_URL,
    feedVersion: feedInfo.feed_version ?? null,
    validFrom: feedInfo.feed_start_date ?? null,
    validTo: feedInfo.feed_end_date ?? null,
    builtAt: new Date().toISOString().slice(0, 10),
    routes: routes.map((r) => [r.route_id, r.route_short_name, r.route_long_name, Number(r.route_type)]),
    stops: stops
      .filter((s) => s.location_type === '0' || s.location_type === '')
      .map((s) => [
        s.stop_id,
        s.stop_code || null,
        s.stop_name,
        round5(Number(s.stop_lat)),
        round5(Number(s.stop_lon)),
        s.vehicle_type === '' ? null : Number(s.vehicle_type),
        s.parent_station || null,
        s.platform_code || null,
        [...(stopRoutes.get(s.stop_id) ?? [])].map((id) => routeIndex.get(id)).filter((i) => i !== undefined).sort((a, b) => a - b),
      ]),
  }
  mkdirSync(join(ROOT, 'worker/providers/hsl'), { recursive: true })
  const indexJson = JSON.stringify(index)
  writeFileSync(INDEX_OUT, indexJson)
  console.log(
    JSON.stringify({
      seconds: Math.round((Date.now() - t0) / 1000),
      indexBytes: indexJson.length,
      routeFiles: routes.length,
      routeAssetBytes: assetBytes,
      shapePoints: points,
      stopsWithRoutes: stopRoutes.size,
    }),
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
