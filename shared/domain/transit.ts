/**
 * Phase 2 multimodal contracts (train, bus, tram, metro, ferry).
 *
 * Every field a provider cannot supply is nullable and stays null: a missing
 * speed is never 0, a missing delay is never "on time", a missing heading is
 * never north. Provider-specific facts live in optional sub-objects (`rail`)
 * so a bus does not carry meaningless train fields.
 *
 * Identity: canonical ids are provider-prefixed (`hsl:18/168`,
 * `digitraffic-rail:2026-12-12:9656`). Original provider ids are kept in
 * `providers`, together with each provider's own observation time.
 */
import { z } from 'zod'
import { OperationalStatus, TransportMode } from './models'

export const ProviderId = z.enum(['digitraffic', 'hsl'])
export type ProviderId = z.infer<typeof ProviderId>

/** One provider's record behind a unified entity. */
export const ProviderRef = z.object({
  provider: ProviderId,
  /** The provider's own identifier, verbatim (e.g. HSL `18/168`, Digitraffic `2026-12-12/9656`). */
  id: z.string(),
  /** When this provider observed the vehicle (ISO 8601), if it says. */
  observedAt: z.string().nullable(),
})
export type ProviderRef = z.infer<typeof ProviderRef>

/**
 * How a unified vehicle was assembled.
 * - `single`:    one provider record
 * - `merged`:    records of two providers linked by a reliable schedule identity (see reconciliation docs)
 * - `ambiguous`: a candidate link existed but was not unique; records kept separate
 * - `conflict`:  a unique candidate was contradicted (e.g. positions too far apart); records kept separate
 */
export const IdentityResolution = z.enum(['single', 'merged', 'ambiguous', 'conflict'])
export type IdentityResolution = z.infer<typeof IdentityResolution>

export const StopRef = z.object({
  /** Canonical stop id (`hsl:1010107`, `digitraffic-rail:HKI`). */
  id: z.string(),
  /** Short public code (HSL `H2014`, station code `HKI`), when known. */
  code: z.string().nullable(),
  name: z.string().nullable(),
})
export type StopRef = z.infer<typeof StopRef>

/** GTFS trip descriptor as the provider sends it. HSL realtime feeds carry no trip_id. */
export const TripRef = z.object({
  id: z.string().nullable(),
  directionId: z.number().int().nullable(),
  /** Service day, YYYY-MM-DD (Finnish local date). */
  startDate: z.string().nullable(),
  /** Scheduled start, HH:MM:SS relative to the service day; may exceed 24:00:00 for trips after midnight. */
  startTime: z.string().nullable(),
  scheduleRelationship: z.string().nullable(),
})
export type TripRef = z.infer<typeof TripRef>

export const Occupancy = z.enum([
  'empty',
  'many_seats_available',
  'few_seats_available',
  'standing_room_only',
  'crushed_standing_room_only',
  'full',
  'not_accepting_passengers',
])
export type Occupancy = z.infer<typeof Occupancy>

/** GTFS-RT VehicleStopStatus relative to `nextStop`. */
export const StopStatus = z.enum(['incoming_at', 'stopped_at', 'in_transit_to'])

export const RailFacts = z.object({
  departureDate: z.string(),
  trainNumber: z.number().int(),
  trainType: z.string().nullable(),
  trainCategory: z.string().nullable(),
  commuterLine: z.string().nullable(),
})

export const TransitVehicle = z.object({
  id: z.string(),
  /** Null when the provider's route is not in the static route index (mode cannot be known). */
  mode: TransportMode.nullable(),
  /** Provider whose record is the identity anchor. */
  provider: ProviderId,
  providers: z.array(ProviderRef).min(1),
  identity: IdentityResolution,
  /** Why records were or were not merged; null for `single`. */
  identityNote: z.string().nullable(),
  /** Display label, e.g. "Bus 550", "Train R 9656". */
  label: z.string(),
  /** Vehicle or train number as the provider states it. */
  vehicleNumber: z.string().nullable(),
  /** Operator code as the provider states it (HSL operator number, Digitraffic short code). */
  operator: z.string().nullable(),
  routeId: z.string().nullable(),
  /** Public route or line name (`550`, `M1`, `R`). */
  routeName: z.string().nullable(),
  trip: TripRef.nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  /** Degrees clockwise from north; null when unknown or ambiguous. */
  headingDegrees: z.number().nullable(),
  speedKmh: z.number().nullable(),
  delaySeconds: z.number().int().nullable(),
  status: OperationalStatus,
  origin: StopRef.nullable(),
  destination: StopRef.nullable(),
  nextStop: StopRef.nullable(),
  nextStopStatus: StopStatus.nullable(),
  occupancy: Occupancy.nullable(),
  /** Provider observation time of the position (ISO 8601). */
  observedAt: z.string().nullable(),
  /** When FinLive fetched the snapshot (ISO 8601). */
  fetchedAt: z.string(),
  /** True when the observation is older than STALE_OBSERVATION_SECONDS, or its time is unknown. */
  stale: z.boolean(),
  rail: RailFacts.nullable(),
})
export type TransitVehicle = z.infer<typeof TransitVehicle>

/** One stop on a vehicle's current trip. */
export const TripStop = z.object({
  /** 1-based position on the trip. */
  sequence: z.number().int(),
  stop: StopRef,
  /** Timetable time (departure, or arrival at the last stop); null when the source has none (HSL realtime). */
  scheduledAt: z.string().nullable(),
  /** Actual or predicted time; null when there is none. */
  estimatedAt: z.string().nullable(),
  /** Null when unknown, never on time by default. */
  delaySeconds: z.number().int().nullable(),
  cancelled: z.boolean(),
  /** Relative to the vehicle; null when the provider does not say where on the trip it is. */
  state: z.enum(['passed', 'next', 'ahead']).nullable(),
})
export type TripStop = z.infer<typeof TripStop>

/** One vehicle in detail: the list record plus the stops of its current trip. */
export const VehicleDetail = TransitVehicle.extend({
  /** Null when no provider lists the trip's stops. */
  tripStops: z.array(TripStop).nullable(),
  tripStopsSource: z.enum(['digitraffic', 'hsl-trip-updates']).nullable(),
})
export type VehicleDetail = z.infer<typeof VehicleDetail>

export const GeometrySource = z.enum(['provider-shape', 'inferred-track'])

export const RoutePattern = z.object({
  id: z.string(),
  directionId: z.number().int().nullable(),
  headsign: z.string().nullable(),
  /** Scheduled trips using this pattern in the static feed period. */
  trips: z.number().int().nullable(),
  stops: z.array(StopRef),
  /** GeoJSON LineString coordinates [lon, lat]; null when no geometry is known. */
  coordinates: z.array(z.tuple([z.number(), z.number()])).nullable(),
  /** `provider-shape`: the operator's published shape. `inferred-track`: matched onto railway centrelines by FinLive. */
  geometrySource: GeometrySource.nullable(),
})
export type RoutePattern = z.infer<typeof RoutePattern>

export const Route = z.object({
  id: z.string(),
  provider: ProviderId,
  mode: TransportMode.nullable(),
  shortName: z.string(),
  longName: z.string().nullable(),
  /** Present on route detail; omitted from lists. */
  patterns: z.array(RoutePattern).optional(),
})
export type Route = z.infer<typeof Route>

export const Stop = z.object({
  id: z.string(),
  provider: ProviderId,
  code: z.string().nullable(),
  name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  /** Modes served, from the static vehicle type and the routes that stop here. */
  modes: z.array(TransportMode),
  /** Canonical route ids whose main patterns stop here. */
  routes: z.array(z.string()),
  platform: z.string().nullable(),
  parentStation: z.string().nullable(),
})
export type Stop = z.infer<typeof Stop>

/** An arrival or departure at a stop. */
export const Departure = z.object({
  type: z.enum(['departure', 'arrival']),
  stop: StopRef,
  routeId: z.string().nullable(),
  routeName: z.string().nullable(),
  mode: TransportMode.nullable(),
  headsign: z.string().nullable(),
  trip: TripRef.nullable(),
  /** Timetable time; null when the source only has predictions. */
  scheduledAt: z.string().nullable(),
  /** Realtime prediction (or actual) time; null when there is none. */
  estimatedAt: z.string().nullable(),
  /** estimated − scheduled; null unless both are known. */
  delaySeconds: z.number().int().nullable(),
  realtime: z.boolean(),
  cancelled: z.boolean(),
  /** Which upstream produced the entry. */
  source: z.enum(['digitransit', 'hsl-trip-updates', 'digitraffic']),
})
export type Departure = z.infer<typeof Departure>

export const ServiceAlert = z.object({
  id: z.string(),
  provider: ProviderId,
  severity: z.enum(['info', 'warning', 'severe', 'unknown']),
  cause: z.string().nullable(),
  effect: z.string().nullable(),
  /** Text in the requested language when available, else Finnish, else any. */
  header: z.string().nullable(),
  description: z.string().nullable(),
  language: z.string().nullable(),
  url: z.string().nullable(),
  activeFrom: z.string().nullable(),
  activeUntil: z.string().nullable(),
  /** In an active period at response time. */
  active: z.boolean(),
  routes: z.array(z.string()),
  stops: z.array(z.string()),
  /** Modes of the affected routes, from the static route index. */
  modes: z.array(TransportMode),
})
export type ServiceAlert = z.infer<typeof ServiceAlert>

export const ProviderCount = z.object({
  provider: ProviderId,
  /** Vehicle records the provider sent that passed validation. */
  records: z.number().int(),
  /** Of those, records with a valid position. */
  positioned: z.number().int(),
  /** Records dropped by validation. */
  rejected: z.number().int().nullable(),
  /** Snapshot state: ok, stale or error. */
  state: z.enum(['ok', 'stale', 'error', 'disabled']),
})

export const TransitNetworkSummary = z.object({
  /** Unified vehicles after reconciliation: a merged commuter train counts once. */
  vehicles: z.number().int(),
  byMode: z.array(z.object({ mode: TransportMode.nullable(), count: z.number().int() })),
  byProvider: z.array(ProviderCount),
  identity: z.object({ merged: z.number().int(), ambiguous: z.number().int(), conflict: z.number().int() }),
  /** Vehicles with a known delay, and how they classify. Unknown delay is never on time. */
  delay: z.object({ known: z.number().int(), unknown: z.number().int(), onTime: z.number().int(), delayed: z.number().int() }),
  /** Bounding box of positioned vehicles, or null. */
  coverage: z.object({ minLon: z.number(), minLat: z.number(), maxLon: z.number(), maxLat: z.number() }).nullable(),
  activeDisruptions: z.number().int().nullable(),
  staleVehicles: z.number().int(),
  latestObservationAt: z.string().nullable(),
})
export type TransitNetworkSummary = z.infer<typeof TransitNetworkSummary>
