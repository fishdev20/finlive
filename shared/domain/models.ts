/**
 * Provider-independent domain contracts shared by the Worker and the React app.
 *
 * Nothing in here may mention Digitraffic field names: adapters translate
 * provider payloads into these shapes, and everything downstream (services,
 * REST API, agent renderers, frontend) only sees these.
 */
import { z } from 'zod'

export const TransportMode = z.enum(['train', 'bus', 'tram', 'metro', 'ferry'])
export type TransportMode = z.infer<typeof TransportMode>

/**
 * Operational status of a train.
 * - `on_time`:   delay known and below the delay threshold (early counts as on time)
 * - `delayed`:   delay known and at or above the threshold
 * - `cancelled`: the provider marks the whole train cancelled
 * - `unknown`:   no delay information (not departed yet, or provider reports unknown delay)
 */
export const OperationalStatus = z.enum(['on_time', 'delayed', 'cancelled', 'unknown'])
export type OperationalStatus = z.infer<typeof OperationalStatus>

/** A delay of this many seconds or more classifies a train as delayed. */
export const DELAY_THRESHOLD_SECONDS = 180

/** A position older than this is reported as stale. */
export const STALE_OBSERVATION_SECONDS = 120

export const StationRef = z.object({
  code: z.string(),
  name: z.string().nullable(),
})
export type StationRef = z.infer<typeof StationRef>

export const Vehicle = z.object({
  /** Provider-prefixed, stable for the life of the trip: `digitraffic-rail:2026-12-11:9`. */
  id: z.string(),
  provider: z.string(),
  mode: TransportMode,
  /** Train number for rail; line/vehicle number for other providers. */
  vehicleNumber: z.string(),
  /** Departure date of the trip (YYYY-MM-DD, Finnish local date). */
  departureDate: z.string().nullable(),
  trainType: z.string().nullable(),
  trainCategory: z.string().nullable(),
  commuterLine: z.string().nullable(),
  operator: z.string().nullable(),
  latitude: z.number(),
  longitude: z.number(),
  speedKmh: z.number().nullable(),
  origin: StationRef.nullable(),
  destination: StationRef.nullable(),
  nextStation: StationRef.nullable(),
  delaySeconds: z.number().int().nullable(),
  status: OperationalStatus,
  /** When the provider observed the position (ISO 8601). */
  observedAt: z.string(),
  /** When FinLive fetched it from the provider (ISO 8601). */
  fetchedAt: z.string(),
  /** Observation older than STALE_OBSERVATION_SECONDS at response time. */
  stale: z.boolean(),
})
export type Vehicle = z.infer<typeof Vehicle>

export const TimetableEvent = z.object({
  station: StationRef,
  type: z.enum(['arrival', 'departure']),
  scheduledAt: z.string(),
  actualAt: z.string().nullable(),
  estimatedAt: z.string().nullable(),
  /** actual − scheduled when actual exists, else estimated − scheduled, else null. */
  delaySeconds: z.number().int().nullable(),
  track: z.string().nullable(),
  cancelled: z.boolean(),
  stopping: z.boolean(),
  commercialStop: z.boolean().nullable(),
})
export type TimetableEvent = z.infer<typeof TimetableEvent>

export const Position = z.object({
  latitude: z.number(),
  longitude: z.number(),
  speedKmh: z.number().nullable(),
  observedAt: z.string(),
  stale: z.boolean(),
})
export type Position = z.infer<typeof Position>

export const Train = z.object({
  id: z.string(),
  provider: z.string(),
  mode: TransportMode,
  trainNumber: z.number().int(),
  departureDate: z.string(),
  trainType: z.string().nullable(),
  trainCategory: z.string().nullable(),
  commuterLine: z.string().nullable(),
  operator: z.string().nullable(),
  cancelled: z.boolean(),
  runningCurrently: z.boolean(),
  origin: StationRef.nullable(),
  destination: StationRef.nullable(),
  nextStation: StationRef.nullable(),
  delaySeconds: z.number().int().nullable(),
  status: OperationalStatus,
  /** Latest position, or null when the train has a timetable but no current position. */
  position: Position.nullable(),
  timetable: z.array(TimetableEvent),
  /**
   * Station codes of every operating point in timetable order, stops and
   * pass-throughs alike (consecutive repeats removed). Lets clients trace the
   * route along the track; the timetable alone lists stops only.
   */
  routeStations: z.array(z.string()),
})
export type Train = z.infer<typeof Train>

export const Station = z.object({
  code: z.string(),
  name: z.string(),
  uicCode: z.number().int().nullable(),
  countryCode: z.string().nullable(),
  latitude: z.number(),
  longitude: z.number(),
  kind: z.enum(['station', 'stopping_point', 'turnout']),
  passengerTraffic: z.boolean(),
})
export type Station = z.infer<typeof Station>

export const BoardEntry = z.object({
  trainId: z.string(),
  trainNumber: z.number().int(),
  departureDate: z.string(),
  trainType: z.string().nullable(),
  commuterLine: z.string().nullable(),
  operator: z.string().nullable(),
  origin: StationRef.nullable(),
  destination: StationRef.nullable(),
  scheduledAt: z.string(),
  estimatedAt: z.string().nullable(),
  actualAt: z.string().nullable(),
  delaySeconds: z.number().int().nullable(),
  track: z.string().nullable(),
  cancelled: z.boolean(),
})
export type BoardEntry = z.infer<typeof BoardEntry>

export const StationBoard = z.object({
  station: Station,
  arrivals: z.array(BoardEntry),
  departures: z.array(BoardEntry),
})
export type StationBoard = z.infer<typeof StationBoard>

/**
 * `disabled`: an optional source that is not configured (e.g. no API key).
 * `idle`: configured, but not requested recently, so nothing is known about it.
 */
export const SourceState = z.enum(['ok', 'stale', 'error', 'disabled', 'idle'])

export const DataSourceStatus = z.object({
  id: z.string(),
  name: z.string(),
  provider: z.string(),
  endpoint: z.string(),
  state: SourceState,
  /** When the data currently served was fetched from the provider. */
  fetchedAt: z.string().nullable(),
  ageSeconds: z.number().nullable(),
  ttlSeconds: z.number(),
  records: z.number().int().nullable(),
  /** Records the provider sent that failed validation and were dropped. */
  rejectedRecords: z.number().int().nullable(),
  error: z.string().nullable(),
})
export type DataSourceStatus = z.infer<typeof DataSourceStatus>

export const NetworkSummary = z.object({
  /** Trains with a current position observation. */
  activeVehicles: z.number().int(),
  onTime: z.number().int(),
  delayed: z.number().int(),
  unknown: z.number().int(),
  /** Trains with a current position whose timetable marks them cancelled (rare). */
  cancelledActive: z.number().int(),
  /** Trains with today's Finnish departure date marked cancelled, all categories. Null when unavailable. */
  cancelledScheduled: z.number().int().nullable(),
  /** Trains the provider reports as running now, with or without a position. Null when unavailable. */
  runningScheduled: z.number().int().nullable(),
  /** Mean delay over active trains with a known delay; early trains count as 0. Null if none known. */
  averageDelaySeconds: z.number().nullable(),
  delayThresholdSeconds: z.number().int(),
  byType: z.array(z.object({ trainType: z.string(), count: z.number().int() })),
  fastest: z.array(Vehicle),
  mostDelayed: z.array(Vehicle),
  /** Newest position observation timestamp. */
  latestObservationAt: z.string().nullable(),
  staleVehicles: z.number().int(),
})
export type NetworkSummary = z.infer<typeof NetworkSummary>

export const Pagination = z.object({
  total: z.number().int(),
  limit: z.number().int(),
  offset: z.number().int(),
  nextOffset: z.number().int().nullable(),
})
export type Pagination = z.infer<typeof Pagination>

export const PaginatedResponse = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), pagination: Pagination })

export const ApiError = z.object({
  error: z.object({
    status: z.number().int(),
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
})
export type ApiError = z.infer<typeof ApiError>
