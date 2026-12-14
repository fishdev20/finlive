/**
 * Phase 2 resource documents: unified vehicles, routes, stops, departures and
 * disruptions. Same envelope and rules as documents.ts: every representation
 * (REST JSON, agent JSON, agent Markdown, React data) is built from these.
 *
 * Partial data is never silent: a failing provider becomes a source error in
 * `freshness.sources` and a sentence in `warnings`.
 */
import {
  HSL_SOURCE,
  MULTIMODAL_SOURCE,
  SCHEMA_VERSION,
  type DisruptionsDocument,
  type DisruptionsQuery,
  type FilterDescriptor,
  type Pagination,
  type RelatedLink,
  type RouteDocument,
  type RoutesDocument,
  type RoutesQuery,
  type ServiceAlert,
  type SourceInfo,
  type StopDocument,
  type StopsDocument,
  type StopsQuery,
  type TransportMode,
  type VehicleDocument,
  type VehiclesDocument,
  type VehiclesQuery,
  DIGITRAFFIC_SOURCE,
} from '@shared/domain'
import type { Services } from '../services'
import { buildFreshness, errorMessage, SOURCES, type SourceOutcome } from '../services/sources'
import { MODE_ORDER, filterVehicles, needs, position } from '../services/transport-service'
import { staticOutcome } from '../services/stop-service'
import { HSL_STATIC } from '../providers/hsl/static'
import { notFound } from '../http/errors'

const paginate = (total: number, limit: number, offset: number): Pagination => ({
  total,
  limit,
  offset,
  nextOffset: offset + limit < total ? offset + limit : null,
})

export const vehiclePath = (id: string) => `/transport/vehicles/${encodeURIComponent(id)}`
export const routePath = (id: string) => `/routes/${encodeURIComponent(id)}`
export const stopPath = (id: string) => `/stops/${encodeURIComponent(id)}`

/** Mode presets of the unified explorer. /transport/trains stays the Phase 1 rail explorer. */
export const MODE_PAGES: Record<string, TransportMode> = { buses: 'bus', trams: 'tram', metro: 'metro', ferries: 'ferry' }
const MODE_PLURAL: Record<TransportMode, string> = { train: 'trains', bus: 'buses', tram: 'trams', metro: 'metro trains', ferry: 'ferries' }

const csvOf = (xs: readonly string[] | undefined) => (xs?.length ? xs.join(',') : null)

export const VEHICLE_FILTERS: FilterDescriptor[] = [
  { name: 'mode', type: 'enum', description: 'Comma-separated modes', values: ['train', 'bus', 'tram', 'metro', 'ferry'] },
  { name: 'provider', type: 'enum', description: 'Comma-separated providers; a merged commuter train matches either', values: ['digitraffic', 'hsl'] },
  { name: 'route', type: 'string', description: 'Comma-separated route names or ids, e.g. 550,M1,R or hsl:2550' },
  { name: 'operator', type: 'string', description: 'Operator code: vr for Digitraffic trains, HSL operator number (e.g. 22) for HSL' },
  { name: 'search', type: 'string', description: 'Label, vehicle number, route name, or origin/destination/next stop name' },
  { name: 'minSpeed', type: 'number', description: 'Minimum speed in km/h; unknown speed never matches' },
  { name: 'maxSpeed', type: 'number', description: 'Maximum speed in km/h; unknown speed never matches' },
  { name: 'minDelay', type: 'number', description: 'Minimum delay in SECONDS; unknown delay never matches (HSL vehicles have no delay)' },
  { name: 'status', type: 'enum', description: 'Comma-separated operational statuses', values: ['on_time', 'delayed', 'cancelled', 'unknown'] },
  { name: 'lat', type: 'number', description: 'Circle centre latitude (with lon)' },
  { name: 'lon', type: 'number', description: 'Circle centre longitude (with lat)' },
  { name: 'radius', type: 'number', description: 'Circle radius in metres, 1–50000 (default 1000)' },
  { name: 'bbox', type: 'bbox', description: 'minLon,minLat,maxLon,maxLat (WGS84)' },
  { name: 'sort', type: 'enum', description: 'default (mode, id), delay, speed, distance (needs lat/lon), observed; unknown values last', values: ['default', 'delay', 'speed', 'distance', 'observed'] },
  { name: 'limit', type: 'number', description: 'Page size, 1–2000 (default 100)' },
  { name: 'offset', type: 'number', description: 'Records to skip (default 0)' },
]

export const STOP_FILTERS: FilterDescriptor[] = [
  { name: 'provider', type: 'enum', description: 'Comma-separated providers', values: ['digitraffic', 'hsl'] },
  { name: 'mode', type: 'enum', description: 'Comma-separated modes served', values: ['train', 'bus', 'tram', 'metro', 'ferry'] },
  { name: 'id', type: 'string', description: 'Comma-separated stop ids, at most 100, e.g. hsl:1010107,digitraffic-rail:HKI' },
  { name: 'route', type: 'string', description: 'Stops on these HSL routes (names or ids)' },
  { name: 'search', type: 'string', description: 'Stop name substring, exact stop code or id' },
  { name: 'lat', type: 'number', description: 'Circle centre latitude (with lon)' },
  { name: 'lon', type: 'number', description: 'Circle centre longitude (with lat)' },
  { name: 'radius', type: 'number', description: 'Circle radius in metres, 1–50000 (default 1000); results sorted by distance' },
  { name: 'bbox', type: 'bbox', description: 'minLon,minLat,maxLon,maxLat (WGS84)' },
  { name: 'limit', type: 'number', description: 'Page size, 1–1000 (default 100)' },
  { name: 'offset', type: 'number', description: 'Records to skip (default 0)' },
]

export const ROUTE_FILTERS: FilterDescriptor[] = [
  { name: 'mode', type: 'enum', description: 'Comma-separated modes', values: ['train', 'bus', 'tram', 'metro', 'ferry'] },
  { name: 'search', type: 'string', description: 'Route short name (prefix) or long name substring' },
  { name: 'limit', type: 'number', description: 'Page size, 1–500 (default 100)' },
  { name: 'offset', type: 'number', description: 'Records to skip (default 0)' },
]

export const DISRUPTION_FILTERS: FilterDescriptor[] = [
  { name: 'mode', type: 'enum', description: 'Comma-separated modes of affected routes', values: ['train', 'bus', 'tram', 'metro', 'ferry'] },
  { name: 'route', type: 'string', description: 'Comma-separated route names or ids' },
  { name: 'stop', type: 'string', description: 'Comma-separated stop ids, e.g. hsl:1010107' },
  { name: 'include', type: 'enum', description: 'active (default): in an active period now; all: everything the feed lists', values: ['active', 'all'] },
  { name: 'lang', type: 'enum', description: 'Preferred text language; falls back to Finnish', values: ['en', 'fi', 'sv'] },
  { name: 'limit', type: 'number', description: 'Page size, 1–200 (default 100)' },
  { name: 'offset', type: 'number', description: 'Records to skip (default 0)' },
]

function sourceFor(providers: { rail: boolean; hsl: boolean }): SourceInfo {
  if (providers.rail && providers.hsl) return MULTIMODAL_SOURCE
  return providers.hsl ? HSL_SOURCE : DIGITRAFFIC_SOURCE
}

const count = <T, K>(xs: T[], key: (x: T) => K) => {
  const m = new Map<K, number>()
  for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1)
  return m
}

// ---- vehicles ---------------------------------------------------------------------------

export interface VehiclesPage {
  /** Canonical URL of the document (path + sorted query). */
  url: string
  /** Set for the mode presets (/transport/buses …): forces the mode filter. */
  preset?: TransportMode
}

export async function vehiclesDocument(s: Services, q: VehiclesQuery, page: VehiclesPage): Promise<VehiclesDocument> {
  const query: VehiclesQuery = page.preset ? { ...q, mode: [page.preset] } : q
  const scope = { modes: query.mode, providers: query.provider }
  const r = await s.transport.vehicles(scope)
  const matched = filterVehicles(r.vehicles, query)
  const pageItems = matched.slice(query.offset, query.offset + query.limit)
  const byMode = count(matched, (m) => m.vehicle.mode)
  const need = needs(scope)
  const title = page.preset ? `Live ${MODE_PLURAL[page.preset]} — Helsinki region (HSL)` : 'Live public transport in Finland'
  return {
    resource: 'vehicles',
    schemaVersion: SCHEMA_VERSION,
    url: page.url,
    title,
    description:
      'Vehicles with their latest reported position from Digitraffic (national railway) and HSL (Helsinki region bus, tram, metro, ferry and commuter train). ' +
      'Commuter trains seen by both providers are merged only when line and scheduled departure agree (see identity). ' +
      'Unknown speed, heading, delay or occupancy is null, never zero or on time. HSL realtime feeds carry no delay.',
    source: sourceFor(need),
    freshness: buildFreshness(r.outcomes, r.latestObservationAt),
    filters: {
      applied: {
        mode: csvOf(query.mode),
        provider: csvOf(query.provider),
        route: csvOf(query.route),
        operator: query.operator ?? null,
        search: query.search ?? null,
        minSpeed: query.minSpeed ?? null,
        maxSpeed: query.maxSpeed ?? null,
        minDelay: query.minDelay ?? null,
        status: csvOf(query.status),
        lat: query.lat ?? null,
        lon: query.lon ?? null,
        radius: query.lat !== undefined ? (query.radius ?? 1000) : null,
        bbox: query.bbox ? `${query.bbox.minLon},${query.bbox.minLat},${query.bbox.maxLon},${query.bbox.maxLat}` : null,
        sort: query.sort ?? (query.lat !== undefined ? 'distance' : 'default'),
        limit: query.limit,
        offset: query.offset,
      },
      available: page.preset ? VEHICLE_FILTERS.filter((f) => f.name !== 'mode') : VEHICLE_FILTERS,
    },
    summary: {
      matched: matched.length,
      returned: pageItems.length,
      byMode: MODE_ORDER.filter((m) => byMode.has(m)).map((m) => ({ mode: m, count: byMode.get(m)! })),
      delayKnown: matched.filter((m) => m.vehicle.delaySeconds !== null).length,
      delayUnknown: matched.filter((m) => m.vehicle.delaySeconds === null).length,
      identity: r.identity,
    },
    data: pageItems.map((m) => ({ ...m.vehicle, distanceMeters: m.distanceMeters })),
    pagination: paginate(matched.length, query.limit, query.offset),
    related: [
      { rel: 'network', href: '/network', title: 'Network summary' },
      { rel: 'disruptions', href: '/disruptions', title: 'Service alerts' },
      { rel: 'api', href: '/api/vehicles', title: 'Vehicles API' },
      ...(pageItems[0] ? [{ rel: 'example-vehicle', href: vehiclePath(pageItems[0].vehicle.id), title: pageItems[0].vehicle.label }] : []),
    ],
    warnings: r.warnings,
  }
}

export async function vehicleDocument(s: Services, id: string): Promise<VehicleDocument> {
  const { vehicle, aliasOf, result } = await s.transport.vehicle(id)
  if (!vehicle) throw notFound(`Vehicle ${id}`)
  const trip = await s.transport.tripStops(vehicle)
  const isRail = vehicle.providers.some((p) => p.provider === 'digitraffic')
  const isHsl = vehicle.providers.some((p) => p.provider === 'hsl')
  const related: RelatedLink[] = [{ rel: 'vehicles', href: '/transport', title: 'All live vehicles' }]
  if (vehicle.rail) related.push({ rel: 'train', href: `/transport/trains/${vehicle.rail.departureDate}/${vehicle.rail.trainNumber}`, title: 'Full train timetable' })
  if (vehicle.routeId && HSL_STATIC.route(vehicle.routeId.slice(4))) related.push({ rel: 'route', href: routePath(vehicle.routeId), title: `Route ${vehicle.routeName ?? vehicle.routeId}` })
  for (const st of [vehicle.nextStop, vehicle.destination]) if (st?.id.startsWith('hsl:')) related.push({ rel: 'stop', href: stopPath(st.id), title: st.name ?? st.id })
  return {
    resource: 'vehicle',
    schemaVersion: SCHEMA_VERSION,
    url: vehiclePath(vehicle.id),
    title: vehicle.label,
    description: [
      vehicle.origin || vehicle.destination ? `${vehicle.origin?.name ?? '?'} → ${vehicle.destination?.name ?? '?'}.` : null,
      aliasOf ? `Requested as ${id}, a provider record merged into ${aliasOf}.` : null,
      vehicle.identityNote,
    ]
      .filter(Boolean)
      .join(' '),
    source: sourceFor({ rail: isRail, hsl: isHsl }),
    freshness: buildFreshness([...result.outcomes, ...trip.outcomes], vehicle.observedAt),
    filters: { applied: {}, available: [] },
    summary: { mode: vehicle.mode, status: vehicle.status, delaySeconds: vehicle.delaySeconds, identity: vehicle.identity, aliasOf },
    data: { ...vehicle, tripStops: trip.stops, tripStopsSource: trip.source },
    pagination: null,
    related,
    // Possible duplicates elsewhere in the list say nothing about this vehicle; its own case is in `identityNote`.
    warnings: [...result.warnings.filter((w) => w !== result.duplicatesWarning), ...trip.warnings],
  }
}

// ---- routes -----------------------------------------------------------------------------

export function routesDocument(s: Services, q: RoutesQuery, url: string): RoutesDocument {
  const all = s.routes.list(q)
  const items = all.slice(q.offset, q.offset + q.limit)
  return {
    resource: 'routes',
    schemaVersion: SCHEMA_VERSION,
    url,
    title: 'HSL routes',
    description: `Routes in the HSL static GTFS feed ${HSL_STATIC.feedVersion ?? ''} (valid ${HSL_STATIC.validFrom ?? '?'}–${HSL_STATIC.validTo ?? '?'}). National long-distance trains are not routes in Digitraffic and are not listed.`.replace('  ', ' '),
    source: HSL_SOURCE,
    freshness: buildFreshness([staticOutcome(s.now())], null),
    filters: { applied: { mode: csvOf(q.mode), search: q.search ?? null, limit: q.limit, offset: q.offset }, available: ROUTE_FILTERS },
    summary: { matched: all.length, returned: items.length },
    data: items,
    pagination: paginate(all.length, q.limit, q.offset),
    related: items.slice(0, 1).map((r) => ({ rel: 'example-route', href: routePath(r.id), title: `Route ${r.shortName}` })),
    warnings: [],
  }
}

export async function routeDocument(s: Services, id: string): Promise<RouteDocument> {
  const [detail, vehicles, alerts] = await Promise.all([
    s.routes.get(id),
    s.hsl.vehicles().then(
      (r) => ({ ok: true as const, r }),
      (e: unknown) => ({ ok: false as const, error: errorMessage(e) }),
    ),
    s.hsl.alerts().then(
      (r) => ({ ok: true as const, r }),
      (e: unknown) => ({ ok: false as const, error: errorMessage(e) }),
    ),
  ])
  const route = detail.route
  if (!route) throw notFound(`Route ${id}`)
  const warnings = [...detail.warnings]
  // Realtime first: it is the primary source of this document's freshness; the static index follows.
  const outcomes: SourceOutcome<unknown>[] = []
  let activeVehicles: number | null = null
  if (vehicles.ok) {
    outcomes.push(...vehicles.r.outcomes)
    activeVehicles = vehicles.r.vehicles.filter((v) => v.routeId === route.id && position(v)).length
  } else {
    outcomes.push({ id: SOURCES.hslVehicles.id, snapshot: null, error: vehicles.error })
    warnings.push(`HSL realtime is unavailable (${vehicles.error}); active vehicles are unknown.`)
  }
  let routeAlerts: ServiceAlert[] = []
  if (alerts.ok) {
    outcomes.push(alerts.r.outcome)
    routeAlerts = alerts.r.alerts.filter((a) => a.active && a.routes.includes(route.id))
  } else {
    outcomes.push({ id: SOURCES.hslAlerts.id, snapshot: null, error: alerts.error })
    warnings.push(`HSL service alerts are unavailable (${alerts.error}).`)
  }
  outcomes.push(staticOutcome(s.now()))
  const patterns = route.patterns ?? []
  return {
    resource: 'route',
    schemaVersion: SCHEMA_VERSION,
    url: routePath(route.id),
    title: `${route.mode ? route.mode[0]!.toUpperCase() + route.mode.slice(1) : 'Route'} ${route.shortName}${route.longName ? ` — ${route.longName}` : ''}`,
    description:
      'Main stop patterns (at least 10% of the busiest pattern’s trips, at most 4 per direction) with the operator’s published shape simplified to 4 m. Active vehicles counts positioned vehicles on this route now.',
    source: HSL_SOURCE,
    freshness: buildFreshness(outcomes, null),
    filters: { applied: {}, available: [] },
    summary: {
      patterns: patterns.length,
      stops: new Set(patterns.flatMap((p) => p.stops.map((x) => x.id))).size,
      activeVehicles,
      activeAlerts: routeAlerts.length,
    },
    data: { ...route, patterns, activeVehicles, alerts: routeAlerts },
    pagination: null,
    related: [
      { rel: 'vehicles', href: `/transport?route=${encodeURIComponent(route.shortName)}&mode=${route.mode ?? ''}`.replace(/&mode=$/, ''), title: `Live vehicles on ${route.shortName}` },
      ...(patterns[0]?.stops[0] ? [{ rel: 'stop', href: stopPath(patterns[0].stops[0].id), title: patterns[0].stops[0].name ?? patterns[0].stops[0].id }] : []),
      { rel: 'routes', href: '/routes', title: 'All routes' },
    ],
    warnings,
  }
}

// ---- stops ------------------------------------------------------------------------------

export async function stopsDocument(s: Services, q: StopsQuery, url: string): Promise<StopsDocument> {
  const r = await s.stops.search(q)
  const items = r.matched.slice(q.offset, q.offset + q.limit)
  const providers = { rail: r.outcomes.some((o) => o.id.startsWith('rail.')), hsl: r.outcomes.some((o) => o.id.startsWith('hsl.')) }
  return {
    resource: 'stops',
    schemaVersion: SCHEMA_VERSION,
    url,
    title: 'Stops and stations',
    description: 'HSL stops from the static GTFS feed and Digitraffic passenger railway stations. With lat/lon, results are within the radius and sorted by distance.',
    source: sourceFor(providers),
    freshness: buildFreshness(r.outcomes, null),
    filters: {
      applied: {
        provider: csvOf(q.provider),
        mode: csvOf(q.mode),
        id: csvOf(q.id),
        route: csvOf(q.route),
        search: q.search ?? null,
        lat: q.lat ?? null,
        lon: q.lon ?? null,
        radius: q.lat !== undefined ? (q.radius ?? 1000) : null,
        bbox: q.bbox ? `${q.bbox.minLon},${q.bbox.minLat},${q.bbox.maxLon},${q.bbox.maxLat}` : null,
        limit: q.limit,
        offset: q.offset,
      },
      available: STOP_FILTERS,
    },
    summary: { matched: r.matched.length, returned: items.length },
    data: items.map((m) => ({ ...m.stop, distanceMeters: m.distanceMeters })),
    pagination: paginate(r.matched.length, q.limit, q.offset),
    related: items.slice(0, 1).map((m) => ({ rel: 'example-stop', href: stopPath(m.stop.id), title: m.stop.name })),
    warnings: r.warnings,
  }
}

/**
 * A stop, with departures when `limit` is given (`/stops/{id}`,
 * `/api/stops/{id}/departures`) or without (`/api/stops/{id}`).
 */
export async function stopDocument(s: Services, id: string, limit: number | null): Promise<StopDocument> {
  const { stop, outcomes: stopOutcomes } = await s.stops.get(id)
  if (!stop) throw notFound(`Stop ${id}`)
  const outcomes: SourceOutcome<unknown>[] = []
  const warnings: string[] = []
  let departures: StopDocument['data']['departures'] = null
  if (limit !== null) {
    try {
      const d = await s.stops.departures(stop, limit)
      departures = d.departures
      outcomes.push(...d.outcomes)
      warnings.push(...d.warnings)
    } catch (e) {
      outcomes.push({ id: stop.provider === 'hsl' ? SOURCES.hslStopTimes.id : SOURCES.stationBoard.id, snapshot: null, error: errorMessage(e) })
      warnings.push(`Departures are unavailable (${errorMessage(e)}).`)
    }
  }
  outcomes.push(...stopOutcomes)
  let alerts: ServiceAlert[] = []
  if (stop.provider === 'hsl') {
    try {
      const a = await s.hsl.alerts()
      outcomes.push(a.outcome)
      alerts = a.alerts.filter((x) => x.active && (x.stops.includes(stop.id) || x.routes.some((r) => stop.routes.includes(r))))
    } catch (e) {
      outcomes.push({ id: SOURCES.hslAlerts.id, snapshot: null, error: errorMessage(e) })
      warnings.push(`HSL service alerts are unavailable (${errorMessage(e)}).`)
    }
  }
  const sources = new Set(departures?.map((d) => d.source))
  const url = limit === null ? `/api/stops/${encodeURIComponent(stop.id)}` : stopPath(stop.id)
  return {
    resource: 'stop',
    schemaVersion: SCHEMA_VERSION,
    url,
    title: `${stop.name}${stop.code ? ` (${stop.code})` : ''}`,
    description:
      limit === null
        ? 'Stop metadata.'
        : `Next ${limit} departures. Scheduled time and delay are null when the source only has predictions; a null delay never means on time.`,
    source: stop.provider === 'hsl' ? HSL_SOURCE : DIGITRAFFIC_SOURCE,
    freshness: buildFreshness(outcomes, null),
    filters: limit === null ? { applied: {}, available: [] } : { applied: { limit }, available: [{ name: 'limit', type: 'number', description: 'Departures, 1–50 (default 20)' }] },
    summary: {
      departures: departures?.length ?? null,
      realtime: departures ? departures.filter((d) => d.realtime).length : null,
      delayKnown: departures ? departures.filter((d) => d.delaySeconds !== null).length : null,
      activeAlerts: alerts.length,
      departuresSource: sources.size === 1 ? [...sources][0]! : null,
    },
    data: { stop, departures, alerts },
    pagination: null,
    related: [
      ...(limit === null ? [{ rel: 'departures', href: `/api/stops/${encodeURIComponent(stop.id)}/departures`, title: 'Upcoming departures' }] : []),
      { rel: 'nearby-vehicles', href: `/transport?lat=${stop.latitude}&lon=${stop.longitude}&radius=1000`, title: 'Vehicles within 1 km' },
      ...stop.routes.slice(0, 5).map((r) => ({ rel: 'route', href: routePath(r), title: `Route ${HSL_STATIC.route(r.slice(4))?.shortName ?? r}` })),
      ...(stop.provider === 'digitraffic' ? [{ rel: 'station', href: `/stations/${encodeURIComponent(stop.code!)}`, title: 'Station arrivals and departures' }] : []),
    ],
    warnings,
  }
}

// ---- disruptions ------------------------------------------------------------------------

function matchesRouteFilter(a: ServiceAlert, routes: string[]) {
  return routes.some((x) => {
    const want = x.toLowerCase()
    return a.routes.some((id) => id.toLowerCase() === want || id.toLowerCase() === `hsl:${want}` || HSL_STATIC.route(id.slice(4))?.shortName.toLowerCase() === want)
  })
}

export async function disruptionsDocument(s: Services, q: DisruptionsQuery, url: string): Promise<DisruptionsDocument> {
  const { alerts, outcome } = await s.hsl.alerts(q.lang)
  const matched = alerts.filter(
    (a) =>
      (q.include === 'all' || a.active) &&
      (!q.mode || a.modes.some((m) => q.mode!.includes(m))) &&
      (!q.route || matchesRouteFilter(a, q.route)) &&
      (!q.stop || a.stops.some((st) => q.stop!.includes(st))),
  )
  const items = matched.slice(q.offset, q.offset + q.limit)
  const bySeverity = { info: 0, warning: 0, severe: 0, unknown: 0 }
  for (const a of matched) bySeverity[a.severity]++
  return {
    resource: 'disruptions',
    schemaVersion: SCHEMA_VERSION,
    url,
    title: 'Service alerts — Helsinki region (HSL)',
    description:
      'HSL GTFS Realtime service alerts. Text is published by HSL and shown as received (language fallback to Finnish). Digitraffic railway traffic notices are not included in this phase.',
    source: HSL_SOURCE,
    freshness: buildFreshness([outcome], null),
    filters: {
      applied: { mode: csvOf(q.mode), route: csvOf(q.route), stop: csvOf(q.stop), include: q.include, lang: q.lang, limit: q.limit, offset: q.offset },
      available: DISRUPTION_FILTERS,
    },
    summary: { matched: matched.length, returned: items.length, active: matched.filter((a) => a.active).length, bySeverity },
    data: items,
    pagination: paginate(matched.length, q.limit, q.offset),
    related: [
      { rel: 'network', href: '/network', title: 'Network summary' },
      ...(q.include === 'active' ? [{ rel: 'all', href: '/disruptions?include=all', title: 'Include alerts outside their active period' }] : []),
    ],
    warnings: outcome.snapshot?.stale ? [`Service alerts are stale (${Math.round(outcome.snapshot.ageSeconds)} s old).`] : [],
  }
}

