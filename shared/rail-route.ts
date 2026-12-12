/**
 * Routes a train along the real railway centrelines (Digitraffic "radat").
 *
 * The network asset is a set of polylines whose junctions share exact
 * vertices (see scripts/build-rail-network.mjs). We turn it into a graph and
 * map-match the train's ordered operating points onto it: every point gets a
 * few candidate vertices on nearby lines, and a dynamic program picks the
 * candidate sequence with the shortest total track distance. Using every
 * pass-through point (not just stops) keeps the route on the right branch.
 *
 * Pure and synchronous: runs in the browser or in tests.
 */

export type LonLat = [number, number]

export type RailNetworkDoc = { source: string; licence: string; lines: number[][] }

export type RailGraph = {
  lon: Float64Array
  lat: Float64Array
  /** Line each vertex was first seen on; used to offer candidates on distinct lines. */
  line: Int32Array
  adjStart: Int32Array
  adjNode: Int32Array
  adjLen: Float64Array
  cells: Map<number, number[]>
}

export type TrackRoute = {
  /** Track-following coordinates. A leg that could not be matched is drawn straight. */
  coordinates: LonLat[]
  /** Legs drawn straight because no track path was found between the points. */
  unmatchedLegs: number
  /** Points without coordinates or too far from any track; skipped. */
  skippedPoints: number
}

const Q = 1e5
const M_PER_DEG = 111_320
const RAD = Math.PI / 180
/** Ground distance in metres (equirectangular at the pair's mean latitude: exact enough below 100 km). */
const distM = (lon1: number, lat1: number, lon2: number, lat2: number) =>
  Math.hypot((lon2 - lon1) * Math.cos(((lat1 + lat2) / 2) * RAD), lat2 - lat1) * M_PER_DEG
// Spatial grid only: a fixed projection at Finland's central latitude. Distances never use it.
const COS_LAT = Math.cos(64 * RAD)
const toX = (lon: number) => lon * M_PER_DEG * COS_LAT
const toY = (lat: number) => lat * M_PER_DEG
const CELL_M = 500
/** Grid metres overstate true east–west metres by up to cos(64°)/cos(70°) ≈ 1.28 in Lapland. */
const GRID_MARGIN = 1.3
const cellKey = (cx: number, cy: number) => cx * 100_000 + cy

/** Candidate search radius around an operating point, and the fallback radius. */
const SNAP_M = 600
const SNAP_FALLBACK_M = 2500
const MAX_CANDIDATES = 4
/** Prefer candidates close to the station: each metre of snap counts double. */
const SNAP_WEIGHT = 2

export function buildRailGraph(doc: RailNetworkDoc): RailGraph {
  const index = new Map<number, number>()
  const lon: number[] = []
  const lat: number[] = []
  const line: number[] = []
  const edges: [number, number][] = []
  doc.lines.forEach((enc, li) => {
    let qlon = enc[0]!
    let qlat = enc[1]!
    let prev = -1
    for (let i = 0; i < enc.length; i += 2) {
      if (i > 0) {
        qlon += enc[i]!
        qlat += enc[i + 1]!
      }
      const key = qlon * 1e7 + qlat
      let id = index.get(key)
      if (id === undefined) {
        id = lon.length
        index.set(key, id)
        lon.push(qlon / Q)
        lat.push(qlat / Q)
        line.push(li)
      }
      if (prev !== -1 && prev !== id) edges.push([prev, id])
      prev = id
    }
  })
  const n = lon.length
  const degree = new Int32Array(n + 1)
  for (const [a, b] of edges) {
    degree[a]!++
    degree[b]!++
  }
  const adjStart = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) adjStart[i + 1] = adjStart[i]! + degree[i]!
  const fill = adjStart.slice(0, n)
  const adjNode = new Int32Array(adjStart[n]!)
  const adjLen = new Float64Array(adjStart[n]!)
  for (const [a, b] of edges) {
    const d = distM(lon[a]!, lat[a]!, lon[b]!, lat[b]!)
    adjNode[fill[a]!] = b
    adjLen[fill[a]!++] = d
    adjNode[fill[b]!] = a
    adjLen[fill[b]!++] = d
  }
  const cells = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    const k = cellKey(Math.floor(toX(lon[i]!) / CELL_M), Math.floor(toY(lat[i]!) / CELL_M))
    const list = cells.get(k)
    if (list) list.push(i)
    else cells.set(k, [i])
  }
  return { lon: Float64Array.from(lon), lat: Float64Array.from(lat), line: Int32Array.from(line), adjStart, adjNode, adjLen, cells }
}

type Candidate = { node: number; snap: number }

/** Nearest vertex on each distinct nearby line, closest first. */
function candidates(g: RailGraph, [plon, plat]: LonLat): Candidate[] {
  const px = toX(plon)
  const py = toY(plat)
  for (const radius of [SNAP_M, SNAP_FALLBACK_M]) {
    const r = Math.ceil((radius * GRID_MARGIN) / CELL_M)
    const cx = Math.floor(px / CELL_M)
    const cy = Math.floor(py / CELL_M)
    const best = new Map<number, Candidate>()
    for (let i = cx - r; i <= cx + r; i++) {
      for (let j = cy - r; j <= cy + r; j++) {
        for (const node of g.cells.get(cellKey(i, j)) ?? []) {
          const d = distM(plon, plat, g.lon[node]!, g.lat[node]!)
          if (d > radius) continue
          const ln = g.line[node]!
          const cur = best.get(ln)
          if (!cur || d < cur.snap) best.set(ln, { node, snap: d })
        }
      }
    }
    if (best.size) {
      const sorted = [...best.values()].sort((a, b) => a.snap - b.snap)
      return radius === SNAP_M ? sorted.slice(0, MAX_CANDIDATES) : sorted.slice(0, 1)
    }
  }
  return []
}

/** Binary min-heap keyed by distance. */
class Heap {
  private keys: number[] = []
  private vals: number[] = []
  get size() {
    return this.keys.length
  }
  push(key: number, val: number) {
    const k = this.keys
    const v = this.vals
    let i = k.length
    k.push(key)
    v.push(val)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (k[p]! <= key) break
      k[i] = k[p]!
      v[i] = v[p]!
      i = p
    }
    k[i] = key
    v[i] = val
  }
  pop(): [number, number] {
    const k = this.keys
    const v = this.vals
    const top: [number, number] = [k[0]!, v[0]!]
    const lastK = k.pop()!
    const lastV = v.pop()!
    if (k.length) {
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        if (l >= k.length) break
        const c = l + 1 < k.length && k[l + 1]! < k[l]! ? l + 1 : l
        if (k[c]! >= lastK) break
        k[i] = k[c]!
        v[i] = v[c]!
        i = c
      }
      k[i] = lastK
      v[i] = lastV
    }
    return top
  }
}

/** Bounded Dijkstra from one vertex; returns distance and path to each reached target. */
function shortestPaths(g: RailGraph, from: number, targets: Set<number>, maxDist: number) {
  const dist = new Map<number, number>([[from, 0]])
  const prev = new Map<number, number>()
  const heap = new Heap()
  heap.push(0, from)
  const found = new Map<number, number>()
  while (heap.size && found.size < targets.size) {
    const [d, u] = heap.pop()
    if (d > (dist.get(u) ?? Infinity)) continue
    if (d > maxDist) break
    if (targets.has(u)) found.set(u, d)
    for (let e = g.adjStart[u]!; e < g.adjStart[u + 1]!; e++) {
      const v = g.adjNode[e]!
      const nd = d + g.adjLen[e]!
      if (nd < (dist.get(v) ?? Infinity)) {
        dist.set(v, nd)
        prev.set(v, u)
        heap.push(nd, v)
      }
    }
  }
  const path = (to: number) => {
    const out = [to]
    let cur = to
    while (cur !== from) {
      cur = prev.get(cur)!
      out.push(cur)
    }
    return out.reverse()
  }
  return { found, path }
}

/**
 * Track-following route through ordered points (e.g. a train's operating
 * points). Points that cannot be snapped are skipped; legs without a track
 * path are drawn straight and counted in `unmatchedLegs`.
 */
export function routeAlongTrack(g: RailGraph, points: LonLat[]): TrackRoute {
  const steps: { point: LonLat; cands: Candidate[] }[] = []
  let skippedPoints = 0
  for (const p of points) {
    const cands = candidates(g, p)
    if (cands.length) steps.push({ point: p, cands })
    else skippedPoints++
  }
  const coordinates: LonLat[] = []
  let unmatchedLegs = 0
  const emit = (nodes: number[]) => {
    for (const n of nodes) {
      const c: LonLat = [g.lon[n]!, g.lat[n]!]
      const last = coordinates.at(-1)
      if (!last || last[0] !== c[0] || last[1] !== c[1]) coordinates.push(c)
    }
  }

  // Dynamic programme over runs of steps that stay connected on the graph.
  let runStart = 0
  while (runStart < steps.length) {
    // cost[i][k]: best cost to reach candidate k of step i; back[i][k]: [prev k, path]
    const cost: number[][] = [steps[runStart]!.cands.map((c) => c.snap * SNAP_WEIGHT)]
    const back: [number, number[]][][] = [[]]
    let i = runStart
    for (; i + 1 < steps.length; i++) {
      const cur = steps[i]!
      const next = steps[i + 1]!
      const straight = distM(cur.point[0], cur.point[1], next.point[0], next.point[1])
      const cap = Math.max(5000, straight * 3 + 3000)
      const targets = new Set(next.cands.map((c) => c.node))
      const nextCost = next.cands.map(() => Infinity)
      const nextBack: [number, number[]][] = next.cands.map(() => [-1, []])
      cur.cands.forEach((c, k) => {
        const base = cost[i - runStart]![k]!
        if (!Number.isFinite(base)) return
        const { found, path } = shortestPaths(g, c.node, targets, cap)
        next.cands.forEach((d, m) => {
          const len = found.get(d.node)
          if (len === undefined) return
          const total = base + len + d.snap * SNAP_WEIGHT
          if (total < nextCost[m]!) {
            nextCost[m] = total
            nextBack[m] = [k, path(d.node)]
          }
        })
      })
      if (!nextCost.some(Number.isFinite)) break
      cost.push(nextCost)
      back.push(nextBack)
    }
    // Backtrack the best candidate chain for steps runStart..i.
    const last = cost.length - 1
    let k = cost[last]!.indexOf(Math.min(...cost[last]!))
    const legs: number[][] = []
    for (let s = last; s > 0; s--) {
      const [pk, path] = back[s]![k]!
      legs.push(path)
      k = pk
    }
    legs.reverse()
    if (legs.length === 0) emit([steps[runStart]!.cands[k]!.node])
    for (const leg of legs) emit(leg)
    // A break: no track path to the next step. Draw that leg straight and restart.
    if (i + 1 < steps.length) {
      unmatchedLegs++
      coordinates.push(steps[i]!.point, steps[i + 1]!.point)
    }
    runStart = i + 1
  }
  return { coordinates, unmatchedLegs, skippedPoints }
}

/** Length of a coordinate path in metres. */
export function pathLengthM(coords: LonLat[]) {
  let total = 0
  for (let i = 1; i < coords.length; i++) total += distM(coords[i - 1]![0], coords[i - 1]![1], coords[i]![0], coords[i]![1])
  return total
}
