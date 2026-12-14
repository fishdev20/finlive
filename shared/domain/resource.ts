/**
 * The resource document: one envelope used by the REST API, the agent JSON
 * representation and (as input) the agent Markdown renderer. Because every
 * representation is built from the same document, human and agent views
 * cannot drift apart.
 */
import type { Departure, IdentityResolution, Route, ServiceAlert, Stop, TransitNetworkSummary, TransitVehicle, VehicleDetail } from './transit'
import type {
  DataSourceStatus,
  TransportMode,
  NetworkSummary,
  Pagination,
  Station,
  StationBoard,
  Train,
  Vehicle,
} from './models'

export const SCHEMA_VERSION = '2.0'

export type ResourceType =
  | 'home'
  | 'trains'
  | 'train'
  | 'stations'
  | 'station'
  | 'station-board'
  | 'network'
  | 'sources'
  | 'vehicles'
  | 'vehicle'
  | 'routes'
  | 'route'
  | 'stops'
  | 'stop'
  | 'disruptions'

export interface SourceInfo {
  name: string
  publisher: string
  url: string
  license: string
  attribution: string
}

export const DIGITRAFFIC_SOURCE: SourceInfo = {
  name: 'Digitraffic Railway API',
  publisher: 'Fintraffic',
  url: 'https://www.digitraffic.fi/en/railway-traffic/',
  license: 'CC BY 4.0',
  attribution: 'Source: Fintraffic / digitraffic.fi, licence CC BY 4.0',
}

export const HSL_SOURCE: SourceInfo = {
  name: 'HSL Open Data (GTFS, GTFS Realtime, Digitransit)',
  publisher: 'Helsingin seudun liikenne HSL',
  url: 'https://www.hsl.fi/en/hsl/open-data',
  license: 'CC BY 4.0',
  attribution: 'Source: HSL / hsl.fi open data, licence CC BY 4.0',
}

/** Source block of documents that combine both providers. */
export const MULTIMODAL_SOURCE: SourceInfo = {
  name: 'Digitraffic Railway API + HSL Open Data',
  publisher: 'Fintraffic; Helsingin seudun liikenne HSL',
  url: 'https://www.digitraffic.fi/en/railway-traffic/ ; https://www.hsl.fi/en/hsl/open-data',
  license: 'CC BY 4.0',
  attribution: `${DIGITRAFFIC_SOURCE.attribution}. ${HSL_SOURCE.attribution}`,
}

export interface Freshness {
  /** When the document's primary source snapshot was fetched from the provider. */
  fetchedAt: string | null
  /** Newest provider observation time, when the resource has one. */
  observedAt: string | null
  /** Age of the primary snapshot at response time, in seconds. */
  ageSeconds: number | null
  /** True when at least one snapshot is served past its TTL because the provider failed. */
  stale: boolean
  /** Snapshots used, with their individual state. */
  sources: Array<Pick<DataSourceStatus, 'id' | 'state' | 'fetchedAt' | 'error'>>
}

export interface FilterDescriptor {
  name: string
  type: 'string' | 'number' | 'enum' | 'bbox'
  description: string
  values?: string[]
}

export interface RelatedLink {
  rel: string
  href: string
  title: string
}

export interface ResourceDocument<TData, TSummary, R extends ResourceType = ResourceType> {
  resource: R
  schemaVersion: typeof SCHEMA_VERSION
  /** Canonical public path of the resource, including applied query. */
  url: string
  title: string
  description: string
  source: SourceInfo
  freshness: Freshness
  filters: {
    applied: Record<string, string | number | null>
    available: FilterDescriptor[]
  }
  summary: TSummary
  data: TData
  pagination: Pagination | null
  related: RelatedLink[]
  /**
   * Partial-data warnings: a provider failed, a snapshot is stale, records
   * could not be reconciled. Empty or absent when the data is complete.
   */
  warnings?: string[]
}

export interface TrainsSummary {
  matched: number
  returned: number
  activeVehicles: number
  onTime: number
  delayed: number
  unknown: number
}
export type TrainsDocument = ResourceDocument<Vehicle[], TrainsSummary, 'trains'>

export interface TrainSummary {
  status: Train['status']
  delaySeconds: number | null
  stops: number
  hasPosition: boolean
}
export type TrainDocument = ResourceDocument<Train, TrainSummary, 'train'>

export interface StationsSummary {
  matched: number
  returned: number
}
export type StationsDocument = ResourceDocument<Station[], StationsSummary, 'stations'>

export interface StationInfoSummary {
  passengerTraffic: boolean
}
export type StationInfoDocument = ResourceDocument<Station, StationInfoSummary, 'station'>

export interface StationSummary {
  arrivals: number
  departures: number
  delayedDepartures: number
}
export type StationDocument = ResourceDocument<StationBoard, StationSummary, 'station-board'>

export interface NetworkDocSummary {
  activeVehicles: number
  onTime: number
  delayed: number
  unknown: number
  averageDelaySeconds: number | null
}
/** Rail network summary (Phase 1 fields) plus the multimodal summary; `transit` is null if it could not be computed. */
export type NetworkOverview = NetworkSummary & { transit: TransitNetworkSummary | null }
export type NetworkDocument = ResourceDocument<NetworkOverview, NetworkDocSummary, 'network'>

export interface SourcesSummary {
  ok: number
  stale: number
  error: number
  /** Sources that are not configured in this deployment (e.g. Digitransit without a key). */
  disabled: number
  /** Configured sources that were not requested recently: their state is unknown. */
  idle: number
}
export type SourcesDocument = ResourceDocument<DataSourceStatus[], SourcesSummary, 'sources'>

export interface HomeData {
  name: string
  tagline: string
  resources: RelatedLink[]
  representations: Array<{ mediaType: string; description: string }>
}
export type HomeDocument = ResourceDocument<HomeData, NetworkDocSummary | null, 'home'>

// ---- Phase 2 documents ---------------------------------------------------------------------

export type WithDistance<T> = T & { distanceMeters: number | null }

export interface VehiclesSummary {
  matched: number
  returned: number
  /** Over matched vehicles. */
  byMode: Array<{ mode: TransportMode | null; count: number }>
  delayKnown: number
  delayUnknown: number
  identity: { merged: number; ambiguous: number; conflict: number }
}
export type VehiclesDocument = ResourceDocument<Array<WithDistance<TransitVehicle>>, VehiclesSummary, 'vehicles'>

export interface VehicleSummary {
  mode: TransportMode | null
  status: TransitVehicle['status']
  delaySeconds: number | null
  identity: IdentityResolution
  /** Set when the requested id is a provider record merged into this vehicle. */
  aliasOf: string | null
}
export type VehicleDocument = ResourceDocument<VehicleDetail, VehicleSummary, 'vehicle'>

export interface RoutesSummary {
  matched: number
  returned: number
}
export type RoutesDocument = ResourceDocument<Route[], RoutesSummary, 'routes'>

export interface RouteDetail extends Route {
  /** Positioned vehicles on this route now; null when HSL realtime is unavailable. */
  activeVehicles: number | null
  alerts: ServiceAlert[]
}
export interface RouteSummary {
  patterns: number
  stops: number
  activeVehicles: number | null
  activeAlerts: number
}
export type RouteDocument = ResourceDocument<RouteDetail, RouteSummary, 'route'>

export interface StopsSummary {
  matched: number
  returned: number
}
export type StopsDocument = ResourceDocument<Array<WithDistance<Stop>>, StopsSummary, 'stops'>

export interface StopDetail {
  stop: Stop
  /** Null when departures were not requested (`/api/stops/{id}`). */
  departures: Departure[] | null
  alerts: ServiceAlert[]
}
export interface StopSummary {
  departures: number | null
  realtime: number | null
  delayKnown: number | null
  activeAlerts: number
  /** Upstream of the departures. */
  departuresSource: Departure['source'] | null
}
export type StopDocument = ResourceDocument<StopDetail, StopSummary, 'stop'>

export interface DisruptionsSummary {
  matched: number
  returned: number
  active: number
  bySeverity: Record<ServiceAlert['severity'], number>
}
export type DisruptionsDocument = ResourceDocument<ServiceAlert[], DisruptionsSummary, 'disruptions'>
