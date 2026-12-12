import type { Vehicle } from './domain'

export interface VehicleFeature {
  type: 'Feature'
  id: string
  geometry: { type: 'Point'; coordinates: [number, number] }
  properties: Omit<Vehicle, 'latitude' | 'longitude' | 'origin' | 'destination' | 'nextStation'> & {
    origin: string | null
    destination: string | null
    nextStation: string | null
  }
}

export interface VehicleCollection {
  type: 'FeatureCollection'
  features: VehicleFeature[]
}

/** GeoJSON from normalized vehicles. Coordinates are [longitude, latitude]. */
export function vehiclesToGeoJSON(vehicles: Vehicle[]): VehicleCollection {
  return {
    type: 'FeatureCollection',
    features: vehicles.map(({ latitude, longitude, origin, destination, nextStation, ...rest }) => ({
      type: 'Feature',
      id: rest.id,
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties: {
        ...rest,
        origin: origin?.code ?? null,
        destination: destination?.code ?? null,
        nextStation: nextStation?.code ?? null,
      },
    })),
  }
}

// ---- Spatial utilities ---------------------------------------------------------------------
// Conventions: positions are [longitude, latitude] (GeoJSON order), distances are metres,
// headings are degrees clockwise from true north in [0, 360).

export type LonLat = [number, number]

const EARTH_RADIUS_M = 6_371_008.8
const RAD = Math.PI / 180

/** True for a finite WGS84 coordinate pair. (0, 0) is rejected: no Finnish vehicle is there, and providers use it as "unset". */
export function isValidLonLat(lon: unknown, lat: unknown): boolean {
  return (
    typeof lon === 'number' &&
    typeof lat === 'number' &&
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= -180 &&
    lon <= 180 &&
    lat >= -90 &&
    lat <= 90 &&
    !(lon === 0 && lat === 0)
  )
}

/** Great-circle distance in metres (haversine). */
export function distanceMeters(a: LonLat, b: LonLat): number {
  const dLat = (b[1] - a[1]) * RAD
  const dLon = (b[0] - a[0]) * RAD
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Initial great-circle bearing from a to b, degrees clockwise from north, in [0, 360). */
export function bearingDegrees(a: LonLat, b: LonLat): number {
  const φ1 = a[1] * RAD
  const φ2 = b[1] * RAD
  const Δλ = (b[0] - a[0]) * RAD
  const y = Math.sin(Δλ) * Math.cos(φ2)
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
  return ((Math.atan2(y, x) / RAD) % 360 + 360) % 360
}

/**
 * Heading from two consecutive observed positions of the same vehicle, or null
 * when it cannot be known: invalid points, non-increasing time, or movement
 * shorter than `minMeters` (GPS jitter would produce a random direction).
 */
export function headingFromPositions(
  prev: { position: LonLat; at: number },
  next: { position: LonLat; at: number },
  minMeters = 15,
): number | null {
  if (!isValidLonLat(...prev.position) || !isValidLonLat(...next.position)) return null
  if (!(next.at > prev.at)) return null
  if (distanceMeters(prev.position, next.position) < minMeters) return null
  return Math.round(bearingDegrees(prev.position, next.position))
}

export interface Bounds {
  minLon: number
  minLat: number
  maxLon: number
  maxLat: number
}

/** Bounding box of the given points, or null when there are none. */
export function boundsOf(points: Iterable<LonLat>): Bounds | null {
  let b: Bounds | null = null
  for (const [lon, lat] of points) {
    if (!b) b = { minLon: lon, minLat: lat, maxLon: lon, maxLat: lat }
    else {
      b.minLon = Math.min(b.minLon, lon)
      b.minLat = Math.min(b.minLat, lat)
      b.maxLon = Math.max(b.maxLon, lon)
      b.maxLat = Math.max(b.maxLat, lat)
    }
  }
  return b
}

/** Items within `radiusM` of `center`, nearest first (ties by key), each with its distance. */
export function withinRadius<T>(items: Iterable<T>, center: LonLat, radiusM: number, position: (t: T) => LonLat | null, key: (t: T) => string) {
  const out: Array<{ item: T; distanceMeters: number }> = []
  for (const item of items) {
    const p = position(item)
    if (!p) continue
    const d = distanceMeters(center, p)
    if (d <= radiusM) out.push({ item, distanceMeters: Math.round(d) })
  }
  return out.sort((a, b) => a.distanceMeters - b.distanceMeters || key(a.item).localeCompare(key(b.item)))
}

/** The `k` nearest items to `center` (ties by key), each with its distance. */
export function nearest<T>(items: Iterable<T>, center: LonLat, k: number, position: (t: T) => LonLat | null, key: (t: T) => string) {
  return withinRadius(items, center, Number.POSITIVE_INFINITY, position, key).slice(0, k)
}

/**
 * Douglas–Peucker simplification with a tolerance in metres, on a local
 * equirectangular projection (accurate to well under a metre at city scale).
 * Endpoints are always kept.
 */
export function simplifyLine(coords: LonLat[], toleranceM: number): LonLat[] {
  if (coords.length <= 2 || toleranceM <= 0) return coords.slice()
  const lat0 = coords[0]![1] * RAD
  const kx = EARTH_RADIUS_M * RAD * Math.cos(lat0)
  const ky = EARTH_RADIUS_M * RAD
  const xy = coords.map(([lon, lat]) => [lon * kx, lat * ky] as const)
  const keep = new Uint8Array(coords.length)
  keep[0] = keep[coords.length - 1] = 1
  const tol2 = toleranceM * toleranceM
  const stack: Array<[number, number]> = [[0, coords.length - 1]]
  while (stack.length) {
    const [i, j] = stack.pop()!
    const [ax, ay] = xy[i]!
    const [bx, by] = xy[j]!
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    let maxD = -1
    let idx = -1
    for (let k = i + 1; k < j; k++) {
      const [px, py] = xy[k]!
      let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2
      t = Math.max(0, Math.min(1, t))
      const ex = ax + t * dx - px
      const ey = ay + t * dy - py
      const d2 = ex * ex + ey * ey
      if (d2 > maxD) {
        maxD = d2
        idx = k
      }
    }
    if (idx !== -1 && maxD > tol2) {
      keep[idx] = 1
      stack.push([i, idx], [idx, j])
    }
  }
  return coords.filter((_, k) => keep[k])
}
