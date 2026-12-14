/**
 * Resource document builders. Each public resource is assembled here once,
 * from the services, and every representation (REST JSON, agent JSON, agent
 * Markdown, and the data the React app renders) comes from these documents.
 */
import {
  DIGITRAFFIC_SOURCE,
  MULTIMODAL_SOURCE,
  OperationalStatus,
  SCHEMA_VERSION,
  type FilterDescriptor,
  type HomeDocument,
  type NetworkDocument,
  type NetworkSummary,
  type Pagination,
  type RelatedLink,
  type SourcesDocument,
  type StationDocument,
  type StationInfoDocument,
  type StationsDocument,
  type StationsQuery,
  type TrainDocument,
  type TrainsDocument,
  type TrainsQuery,
} from '@shared/domain'
import type { Services } from '../services'
import { buildFreshness, type SourceOutcome } from '../services/sources'
import { filterVehicles } from '../services/railway-service'
import { summarize } from '../services/network-service'
import { notFound } from '../http/errors'

const paginate = (total: number, limit: number, offset: number): Pagination => ({
  total,
  limit,
  offset,
  nextOffset: offset + limit < total ? offset + limit : null,
})

/** Deterministic public URL: path + sorted query. */
export function canonicalUrl(path: string, params?: URLSearchParams) {
  if (!params) return path
  const sorted = [...params].filter(([, v]) => v !== '').sort(([a], [b]) => a.localeCompare(b))
  return sorted.length ? `${path}?${new URLSearchParams(sorted)}` : path
}

const asOutcome = <T>(id: string, snapshot: SourceOutcome<T>['snapshot'], error?: string) =>
  (snapshot ? { id, snapshot } : { id, snapshot: null, error: error ?? 'unavailable' }) as SourceOutcome<unknown>

export const TRAIN_FILTERS: FilterDescriptor[] = [
  { name: 'trainType', type: 'string', description: 'Comma-separated train types, e.g. IC,S,HL (case-insensitive)' },
  { name: 'operator', type: 'string', description: 'Operator short code, e.g. vr' },
  { name: 'minSpeed', type: 'number', description: 'Minimum speed in km/h; vehicles with unknown speed are excluded' },
  { name: 'maxSpeed', type: 'number', description: 'Maximum speed in km/h; vehicles with unknown speed are excluded' },
  { name: 'minDelay', type: 'number', description: 'Minimum current delay in minutes; unknown delay never matches' },
  { name: 'status', type: 'enum', description: 'Comma-separated operational statuses', values: OperationalStatus.options },
  { name: 'bbox', type: 'bbox', description: 'minLon,minLat,maxLon,maxLat (WGS84)' },
  { name: 'search', type: 'string', description: 'Train number, type+number (IC 9), commuter line, or station name/code' },
  { name: 'limit', type: 'number', description: 'Page size, 1–500 (default 100)' },
  { name: 'offset', type: 'number', description: 'Records to skip (default 0)' },
]

export const STATION_FILTERS: FilterDescriptor[] = [
  { name: 'search', type: 'string', description: 'Station name substring or exact station code' },
  { name: 'bbox', type: 'bbox', description: 'minLon,minLat,maxLon,maxLat (WGS84)' },
  { name: 'passenger', type: 'enum', description: 'Only stations with/without passenger traffic', values: ['true', 'false'] },
  { name: 'limit', type: 'number', description: 'Page size, 1–1000 (default 100)' },
  { name: 'offset', type: 'number', description: 'Records to skip (default 0)' },
]

const CORE_LINKS: RelatedLink[] = [
  { rel: 'transport', href: '/transport', title: 'Live vehicles, all modes' },
  { rel: 'trains', href: '/transport/trains', title: 'Live trains' },
  { rel: 'routes', href: '/routes', title: 'HSL routes' },
  { rel: 'disruptions', href: '/disruptions', title: 'Service alerts' },
  { rel: 'network', href: '/network', title: 'Network summary' },
  { rel: 'stations', href: '/api/stations', title: 'Railway stations' },
  { rel: 'sources', href: '/api/sources', title: 'Data source status' },
  { rel: 'llms', href: '/llms.txt', title: 'Agent discovery' },
  { rel: 'openapi', href: '/openapi.json', title: 'OpenAPI description' },
]

function appliedTrainFilters(q: TrainsQuery): Record<string, string | number | null> {
  return {
    trainType: q.trainType?.join(',') ?? null,
    operator: q.operator ?? null,
    minSpeed: q.minSpeed ?? null,
    maxSpeed: q.maxSpeed ?? null,
    minDelay: q.minDelay ?? null,
    status: q.status?.join(',') ?? null,
    bbox: q.bbox ? `${q.bbox.minLon},${q.bbox.minLat},${q.bbox.maxLon},${q.bbox.maxLat}` : null,
    search: q.search ?? null,
    limit: q.limit,
    offset: q.offset,
  }
}

export async function trainsDocument(s: Services, q: TrainsQuery, url: string): Promise<TrainsDocument> {
  const r = await s.railway.vehicles()
  const matched = filterVehicles(r.vehicles, q)
  const page = matched.slice(q.offset, q.offset + q.limit)
  const net = summarize(r.vehicles, null)
  return {
    resource: 'trains',
    schemaVersion: SCHEMA_VERSION,
    url,
    title: 'Live trains in Finland',
    description: 'Trains with a current position, joined with live schedule data. One record per train (departure date + train number).',
    source: DIGITRAFFIC_SOURCE,
    freshness: buildFreshness(r.outcomes, r.latestObservationAt),
    filters: { applied: appliedTrainFilters(q), available: TRAIN_FILTERS },
    summary: {
      matched: matched.length,
      returned: page.length,
      activeVehicles: net.activeVehicles,
      onTime: net.onTime,
      delayed: net.delayed,
      unknown: net.unknown,
    },
    data: page,
    pagination: paginate(matched.length, q.limit, q.offset),
    related: [
      { rel: 'network', href: '/network', title: 'Network summary' },
      { rel: 'geojson', href: '/api/trains.geojson', title: 'Same trains as GeoJSON' },
      ...(page[0] ? [{ rel: 'example-train', href: trainPath(page[0].departureDate!, page[0].vehicleNumber), title: `Train ${page[0].vehicleNumber}` }] : []),
    ],
  }
}

export const trainPath = (date: string, number: string | number) => `/transport/trains/${date}/${number}`
export const stationPath = (code: string) => `/stations/${encodeURIComponent(code)}`

export async function trainDocument(s: Services, date: string, number: number): Promise<TrainDocument> {
  const { train, outcomes } = await s.railway.train(date, number)
  if (!train) throw notFound(`Train ${number} on ${date}`)
  const label = [train.trainType, train.trainNumber].filter(Boolean).join(' ')
  return {
    resource: 'train',
    schemaVersion: SCHEMA_VERSION,
    url: trainPath(date, number),
    title: `Train ${label} (${date})`,
    description: `${train.origin?.name ?? train.origin?.code ?? '?'} → ${train.destination?.name ?? train.destination?.code ?? '?'}. Full timetable with scheduled, estimated and actual times at each stop.`,
    source: DIGITRAFFIC_SOURCE,
    freshness: buildFreshness(outcomes, train.position?.observedAt ?? null),
    filters: { applied: {}, available: [] },
    summary: {
      status: train.status,
      delaySeconds: train.delaySeconds,
      stops: new Set(train.timetable.map((e) => e.station.code)).size,
      hasPosition: train.position !== null,
    },
    data: train,
    pagination: null,
    related: [
      { rel: 'trains', href: '/transport/trains', title: 'All live trains' },
      ...[train.origin, train.destination]
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .map((st) => ({ rel: 'station', href: stationPath(st.code), title: st.name ?? st.code })),
    ],
  }
}

export async function stationsDocument(s: Services, q: StationsQuery, url: string): Promise<StationsDocument> {
  const { items, total, snapshot } = await s.stations.search(q)
  return {
    resource: 'stations',
    schemaVersion: SCHEMA_VERSION,
    url,
    title: 'Railway stations',
    description: 'Finnish railway stations, stopping points and turnouts from Digitraffic metadata.',
    source: DIGITRAFFIC_SOURCE,
    freshness: buildFreshness([asOutcome('rail.stations', snapshot)], null),
    filters: {
      applied: { search: q.search ?? null, passenger: q.passenger === undefined ? null : String(q.passenger), limit: q.limit, offset: q.offset },
      available: STATION_FILTERS,
    },
    summary: { matched: total, returned: items.length },
    data: items,
    pagination: paginate(total, q.limit, q.offset),
    related: items.slice(0, 1).map((st) => ({ rel: 'example-station', href: stationPath(st.code), title: st.name })),
  }
}

export async function stationInfoDocument(s: Services, code: string): Promise<StationInfoDocument> {
  const { station, snapshot } = await s.stations.get(code)
  if (!station) throw notFound(`Station ${code}`)
  return {
    resource: 'station',
    schemaVersion: SCHEMA_VERSION,
    url: `/api/stations/${encodeURIComponent(code)}`,
    title: `${station.name} (${station.code})`,
    description: 'Railway station metadata.',
    source: DIGITRAFFIC_SOURCE,
    freshness: buildFreshness([asOutcome('rail.stations', snapshot)], null),
    filters: { applied: {}, available: [] },
    summary: { passengerTraffic: station.passengerTraffic },
    data: station,
    pagination: null,
    related: [{ rel: 'departures', href: stationPath(code), title: 'Arrivals and departures' }],
  }
}

export async function stationBoardDocument(s: Services, code: string, limit: number): Promise<StationDocument> {
  const { station, snapshot: stationSnap } = await s.stations.get(code)
  if (!station) throw notFound(`Station ${code}`)
  const board = await s.stations.board(code, limit)
  const { arrivals, departures } = board.value
  return {
    resource: 'station-board',
    schemaVersion: SCHEMA_VERSION,
    url: stationPath(code),
    title: `${station.name} (${station.code}) — arrivals and departures`,
    description: `Next ${limit} arriving and departing trains that stop at ${station.name}. Times are ISO 8601 UTC.`,
    source: DIGITRAFFIC_SOURCE,
    freshness: buildFreshness([asOutcome('rail.station-board', board), asOutcome('rail.stations', stationSnap)], null),
    filters: { applied: { limit }, available: [{ name: 'limit', type: 'number', description: 'Trains per direction, 1–50 (default 20)' }] },
    summary: {
      arrivals: arrivals.length,
      departures: departures.length,
      delayedDepartures: departures.filter((d) => (d.delaySeconds ?? 0) >= 180).length,
    },
    data: { station, arrivals, departures },
    pagination: null,
    related: [
      { rel: 'station', href: `/api/stations/${encodeURIComponent(code)}`, title: 'Station metadata' },
      { rel: 'trains', href: `/transport/trains?search=${encodeURIComponent(code)}`, title: `Live trains via ${station.name}` },
    ],
  }
}

function networkSummaryOf(n: NetworkSummary) {
  return {
    activeVehicles: n.activeVehicles,
    onTime: n.onTime,
    delayed: n.delayed,
    unknown: n.unknown,
    averageDelaySeconds: n.averageDelaySeconds,
  }
}

export async function networkDocument(s: Services): Promise<NetworkDocument> {
  // Rail summary (Phase 1 contract) and the multimodal summary are computed independently:
  // an HSL outage leaves the rail figures intact, and the multimodal part says what is missing.
  const [{ summary, result }, transit] = await Promise.all([
    s.network.summary(),
    s.network.transit().then(
      (t) => ({ ok: true as const, t }),
      (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }),
    ),
  ])
  const outcomes = [...result.outcomes]
  const warnings: string[] = []
  if (transit.ok) {
    for (const o of transit.t.outcomes) if (!outcomes.some((x) => x.id === o.id)) outcomes.push(o)
    warnings.push(...transit.t.warnings)
  } else warnings.push(`The multimodal summary is unavailable (${transit.error}).`)
  return {
    resource: 'network',
    schemaVersion: SCHEMA_VERSION,
    url: '/network',
    title: 'Finnish transport network — current state',
    description:
      'Railway counts are over trains with a current position (Digitraffic). `transit` covers every mode and provider; a commuter train seen by both providers counts once. ' +
      'Delayed means current delay ≥ 3 min; unknown means no delay information and is never counted as on time. HSL realtime feeds carry no delay. No historical data is kept.',
    source: MULTIMODAL_SOURCE,
    freshness: buildFreshness(outcomes, summary.latestObservationAt),
    filters: { applied: {}, available: [] },
    summary: networkSummaryOf(summary),
    data: { ...summary, transit: transit.ok ? transit.t.summary : null },
    pagination: null,
    related: CORE_LINKS.filter((l) => l.rel !== 'network'),
    warnings,
  }
}

export async function sourcesDocument(s: Services): Promise<SourcesDocument> {
  const sources = await s.network.sources(s.digitransitConfigured)
  return {
    resource: 'sources',
    schemaVersion: SCHEMA_VERSION,
    url: '/api/sources',
    title: 'Data source status',
    description:
      'Observed state of each upstream source at request time: ok (within TTL or just refreshed), stale (refresh failed, older snapshot served), error (no data), disabled (not configured, e.g. no Digitransit key), idle (configured, but not requested in the last 15 minutes, so nothing is known). Digitransit is asked for one stop at a time; its row describes the last such request.',
    source: MULTIMODAL_SOURCE,
    freshness: {
      fetchedAt: sources.reduce<string | null>((m, x) => (x.fetchedAt && (!m || x.fetchedAt < m) ? x.fetchedAt : m), null),
      observedAt: null,
      ageSeconds: sources.reduce<number | null>((m, x) => (x.ageSeconds !== null && (m === null || x.ageSeconds > m) ? x.ageSeconds : m), null),
      stale: sources.some((x) => x.state === 'stale'),
      sources: sources.map((x) => ({ id: x.id, state: x.state, fetchedAt: x.fetchedAt, error: x.error })),
    },
    filters: { applied: {}, available: [] },
    summary: {
      ok: sources.filter((x) => x.state === 'ok').length,
      stale: sources.filter((x) => x.state === 'stale').length,
      error: sources.filter((x) => x.state === 'error').length,
      disabled: sources.filter((x) => x.state === 'disabled').length,
      idle: sources.filter((x) => x.state === 'idle').length,
    },
    data: sources,
    pagination: null,
    related: [{ rel: 'health', href: '/api/health', title: 'Application health' }],
  }
}

export async function homeDocument(s: Services): Promise<HomeDocument> {
  let summary: HomeDocument['summary'] = null
  let freshness: HomeDocument['freshness']
  try {
    const { summary: n, result } = await s.network.summary()
    summary = networkSummaryOf(n)
    freshness = buildFreshness(result.outcomes, n.latestObservationAt)
  } catch (e) {
    freshness = buildFreshness([{ id: 'rail.locations', snapshot: null, error: e instanceof Error ? e.message : String(e) }], null)
  }
  return {
    resource: 'home',
    schemaVersion: SCHEMA_VERSION,
    url: '/',
    title: 'FinLive — Finland in motion',
    description:
      'Real-time Finnish railway explorer. Every page URL serves an interactive app to browsers (text/html), and dedicated Markdown (text/markdown) or JSON (application/json) to agents, from the same data.',
    source: DIGITRAFFIC_SOURCE,
    freshness,
    filters: { applied: {}, available: [] },
    summary,
    data: {
      name: 'FinLive',
      tagline: 'One network, two interfaces',
      resources: CORE_LINKS,
      representations: [
        { mediaType: 'text/html', description: 'Interactive React application (default)' },
        { mediaType: 'text/markdown', description: 'Compact Markdown for language models' },
        { mediaType: 'application/json', description: `Structured resource document (schemaVersion ${SCHEMA_VERSION})` },
      ],
    },
    pagination: null,
    related: CORE_LINKS,
  }
}
