#!/usr/bin/env node
/**
 * Builds public/data/rail-network.json: the Finnish railway centrelines as a
 * compact, routable polyline set, so the map can draw a train's route along
 * the real track instead of straight lines between stations.
 *
 * Source: Fintraffic / Digitraffic infrastructure API, "radat" (railway lines),
 * CC BY 4.0. Run occasionally; the network changes rarely.
 *
 *   node scripts/build-rail-network.mjs            # fetch from Digitraffic
 *   node scripts/build-rail-network.mjs radat.json # use a downloaded copy
 *
 * Output format (all coordinates are integers: degrees × 1e5, WGS84):
 *   { source, licence, generatedAt, lines: [[lon0, lat0, dLon1, dLat1, ...], ...] }
 * Each line is delta-encoded after its first vertex. Line ends that touch
 * another line are snapped onto an exact shared vertex, so a graph can be
 * built by joining identical coordinates.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const SRC = 'https://rata.digitraffic.fi/infra-api/0.8/radat.geojson'
const OUT = new URL('../public/data/rail-network.json', import.meta.url)
const SIMPLIFY_M = 6 // Douglas–Peucker tolerance
const JOIN_M = 30 // max gap between a line end and another line to count as a junction
const Q = 1e5

const M_PER_DEG_LAT = 111_320
const mx = (lon, lat) => lon * M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180)
const my = (lat) => lat * M_PER_DEG_LAT

async function load() {
  const file = process.argv[2]
  if (file) return JSON.parse(readFileSync(file, 'utf8'))
  const now = new Date().toISOString().slice(0, 19) + 'Z'
  const url = `${SRC}?time=${now}/${now}&srsName=crs:84`
  const res = await fetch(url, { headers: { 'Digitraffic-User': 'finlive/0.1', 'Accept-Encoding': 'gzip' } })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`)
  return res.json()
}

function simplify(points, tol) {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    const [ax, ay] = [mx(...points[a]), my(points[a][1])]
    const [bx, by] = [mx(...points[b]), my(points[b][1])]
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    let max = -1
    let idx = -1
    for (let i = a + 1; i < b; i++) {
      const px = mx(...points[i]) - ax
      const py = my(points[i][1]) - ay
      const t = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0
      const d = Math.hypot(px - t * dx, py - t * dy)
      if (d > max) {
        max = d
        idx = i
      }
    }
    if (max > tol) {
      keep[idx] = 1
      stack.push([a, idx], [idx, b])
    }
  }
  return points.filter((_, i) => keep[i])
}

const data = await load()
let lines = []
for (const f of data.features ?? []) {
  const g = f.geometry
  if (!g) continue
  const parts = g.type === 'MultiLineString' ? g.coordinates : g.type === 'LineString' ? [g.coordinates] : []
  for (const p of parts) if (p.length >= 2) lines.push(p.map(([lon, lat]) => [Math.round(lon * Q), Math.round(lat * Q)]))
}
const rawPoints = lines.reduce((n, l) => n + l.length, 0)

// --- Junctions: snap each line end onto the nearest vertex or segment of another line.
const deg = (v) => v / Q
const toM = ([lon, lat]) => [mx(deg(lon), deg(lat)), my(deg(lat))]
const CELL = 200 // metres
const grid = new Map()
const cellKey = (x, y) => `${Math.floor(x / CELL)}:${Math.floor(y / CELL)}`
lines.forEach((line, li) => {
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, ay] = toM(line[i])
    const [bx, by] = toM(line[i + 1])
    const x0 = Math.floor(Math.min(ax, bx) / CELL), x1 = Math.floor(Math.max(ax, bx) / CELL)
    const y0 = Math.floor(Math.min(ay, by) / CELL), y1 = Math.floor(Math.max(ay, by) / CELL)
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = `${x}:${y}`
      if (!grid.has(k)) grid.set(k, [])
      grid.get(k).push([li, i])
    }
  }
})

const inserts = new Map() // lineIndex -> [{ seg, t, pt }]
let joined = 0
lines.forEach((line, li) => {
  for (const end of [0, line.length - 1]) {
    const [px, py] = toM(line[end])
    let best = null
    const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL)
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) {
      for (const [lj, s] of grid.get(`${x}:${y}`) ?? []) {
        if (lj === li) continue
        const a = lines[lj][s], b = lines[lj][s + 1]
        const [ax, ay] = toM(a), [bx, by] = toM(b)
        const dx = bx - ax, dy = by - ay
        const len2 = dx * dx + dy * dy
        const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
        const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
        if (d <= JOIN_M && (!best || d < best.d)) best = { d, lj, s, t, a, b }
      }
    }
    if (!best) continue
    joined++
    // Use an existing vertex when the closest point is (nearly) one, else insert one.
    let pt
    if (best.t < 0.02) pt = best.a
    else if (best.t > 0.98) pt = best.b
    else {
      pt = [Math.round(best.a[0] + best.t * (best.b[0] - best.a[0])), Math.round(best.a[1] + best.t * (best.b[1] - best.a[1]))]
      if (!inserts.has(best.lj)) inserts.set(best.lj, [])
      inserts.get(best.lj).push({ seg: best.s, t: best.t, pt })
    }
    line[end] = pt
  }
})
for (const [lj, list] of inserts) {
  const line = lines[lj]
  list.sort((p, q) => q.seg - p.seg || q.t - p.t) // insert from the back so indices stay valid
  for (const { seg, pt } of list) line.splice(seg + 1, 0, pt)
}

// Junction vertices must survive simplification: mark every shared coordinate.
const count = new Map()
for (const line of lines) for (const p of line) count.set(`${p[0]},${p[1]}`, (count.get(`${p[0]},${p[1]}`) ?? 0) + 1)
const out = []
for (const line of lines) {
  // Split at shared vertices, simplify each piece, re-join.
  const pieces = []
  let cur = [line[0]]
  for (let i = 1; i < line.length; i++) {
    cur.push(line[i])
    if (i < line.length - 1 && count.get(`${line[i][0]},${line[i][1]}`) > 1) {
      pieces.push(cur)
      cur = [line[i]]
    }
  }
  pieces.push(cur)
  const merged = []
  for (const piece of pieces) {
    const s = simplify(piece.map(([lon, lat]) => [deg(lon), deg(lat)]), SIMPLIFY_M).map(([lon, lat]) => [Math.round(lon * Q), Math.round(lat * Q)])
    merged.push(...(merged.length ? s.slice(1) : s))
  }
  const dedup = merged.filter((p, i) => i === 0 || p[0] !== merged[i - 1][0] || p[1] !== merged[i - 1][1])
  if (dedup.length < 2) continue
  const enc = [dedup[0][0], dedup[0][1]]
  for (let i = 1; i < dedup.length; i++) enc.push(dedup[i][0] - dedup[i - 1][0], dedup[i][1] - dedup[i - 1][1])
  out.push(enc)
}

// Connectivity report: components over shared coordinates.
const parent = new Map()
const find = (k) => {
  while (parent.get(k) !== k) {
    parent.set(k, parent.get(parent.get(k)))
    k = parent.get(k)
  }
  return k
}
const union = (a, b) => {
  for (const k of [a, b]) if (!parent.has(k)) parent.set(k, k)
  parent.set(find(a), find(b))
}
for (const enc of out) {
  let lon = enc[0], lat = enc[1]
  let prev = `${lon},${lat}`
  for (let i = 2; i < enc.length; i += 2) {
    lon += enc[i]
    lat += enc[i + 1]
    const k = `${lon},${lat}`
    union(prev, k)
    prev = k
  }
}
const sizes = new Map()
for (const k of parent.keys()) sizes.set(find(k), (sizes.get(find(k)) ?? 0) + 1)
const comps = [...sizes.values()].sort((a, b) => b - a)

const doc = {
  source: 'Fintraffic / Digitraffic infrastructure API (radat), https://rata.digitraffic.fi/infra-api/',
  licence: 'CC BY 4.0',
  generatedAt: new Date().toISOString(),
  encoding: 'Per line: [lon0, lat0, dLon1, dLat1, …], integers of degrees × 1e5 (WGS84).',
  lines: out,
}
mkdirSync(new URL('.', OUT), { recursive: true })
const json = JSON.stringify(doc)
writeFileSync(OUT, json)
const outPoints = out.reduce((n, l) => n + l.length / 2, 0)
console.log(
  `lines ${out.length} · points ${rawPoints} → ${outPoints} · junctions snapped ${joined} · components ${comps.length} (largest ${comps[0]} vertices, next ${comps.slice(1, 8).join(', ')}) · ${(json.length / 1024).toFixed(0)} KB`,
)
