/**
 * Static HSL metadata (routes, stops), prebuilt from the official HSL GTFS
 * feed by scripts/build-hsl-static.mjs and bundled with the Worker. Parsed
 * once per isolate at startup, so looking up a route's mode or a stop's name
 * costs no request and no per-request CPU for parsing.
 *
 * The data is only as current as the last build: `validFrom`/`validTo` are
 * the GTFS feed's own validity dates, and are reported in /api/sources.
 */
import type { Stop, StopRef, TransportMode } from '@shared/domain'
import raw from './static-index.json'

/** [route_id, short_name, long_name, route_type] */
type RawRoute = [string, string, string, number]
/** [stop_id, stop_code, stop_name, lat, lon, vehicle_type, parent_station, platform_code, route indexes] */
type RawStop = [string, string | null, string, number, number, number | null, string | null, string | null, number[]]

interface RawIndex {
  source: string
  feedVersion: string | null
  validFrom: string | null
  validTo: string | null
  builtAt: string
  routes: RawRoute[]
  stops: RawStop[]
}

const index = raw as unknown as RawIndex

/**
 * GTFS route_type → FinLive mode, as used in HSL's feed (verified against routes.txt):
 * 0 tram, 900 light rail (Jokeri, line 15), 1 metro, 109 suburban rail, 4 ferry,
 * 3 and 700–799 bus (HSL uses 701 regional, 702 express/trunk, 704 local).
 */
export function modeOfRouteType(type: number | null | undefined): TransportMode | null {
  if (type === null || type === undefined) return null
  if (type === 0 || type === 900) return 'tram'
  if (type === 1) return 'metro'
  if (type === 2 || type === 109) return 'train'
  if (type === 4) return 'ferry'
  if (type === 3 || (type >= 700 && type <= 799)) return 'bus'
  return null
}

export interface HslRoute {
  /** GTFS route_id, e.g. `3001R`. */
  routeId: string
  /** Canonical id, e.g. `hsl:3001R`. */
  id: string
  shortName: string
  longName: string | null
  routeType: number
  mode: TransportMode | null
}

export const hslRouteId = (routeId: string) => `hsl:${routeId}`
export const hslStopId = (stopId: string) => `hsl:${stopId}`
/** Inverse of hslRouteId / hslStopId; null when the id is not an HSL id. */
export const fromHslId = (id: string) => (id.startsWith('hsl:') && id.length > 4 ? id.slice(4) : null)

const routes: HslRoute[] = index.routes.map(([routeId, shortName, longName, routeType]) => ({
  routeId,
  id: hslRouteId(routeId),
  shortName,
  longName: longName || null,
  routeType,
  mode: modeOfRouteType(routeType),
}))
const routesById = new Map(routes.map((r) => [r.routeId, r]))

const stops: Stop[] = index.stops.map(([stopId, code, name, lat, lon, vehicleType, parent, platform, routeIdx]) => {
  const served = routeIdx.map((i) => routes[i]).filter((r): r is HslRoute => r !== undefined)
  const modes = new Set<TransportMode>()
  const own = modeOfRouteType(vehicleType)
  if (own) modes.add(own)
  for (const r of served) if (r.mode) modes.add(r.mode)
  return {
    id: hslStopId(stopId),
    provider: 'hsl',
    code,
    name,
    latitude: lat,
    longitude: lon,
    modes: [...modes].sort(),
    routes: served.map((r) => r.id),
    platform,
    parentStation: parent ? hslStopId(parent) : null,
  }
})
const stopsById = new Map(stops.map((s) => [s.id, s]))

export const HSL_STATIC = {
  source: index.source,
  feedVersion: index.feedVersion,
  validFrom: index.validFrom,
  validTo: index.validTo,
  builtAt: index.builtAt,
  routes,
  stops,
  route: (routeId: string) => routesById.get(routeId) ?? null,
  stop: (canonicalId: string) => stopsById.get(canonicalId) ?? null,
  /** StopRef for a GTFS stop_id; the name is null when the stop is not in the static index. */
  stopRef(stopId: string): StopRef {
    const s = stopsById.get(hslStopId(stopId))
    return { id: hslStopId(stopId), code: s?.code ?? null, name: s?.name ?? null }
  },
}
