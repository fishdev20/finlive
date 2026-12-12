/**
 * HSL GTFS-RT records → FinLive domain contracts.
 *
 * What the HSL feeds do and do not provide (verified 2026-12-12, 768 vehicles,
 * 23,212 stop time updates):
 * - no route_type: the mode comes from the static route index; an unknown
 *   route gives mode null, never a guess
 * - no trip_id: a trip is route + direction + service date + start time
 * - no delay anywhere (times only), so HSL vehicles have delaySeconds null
 *   and status `unknown` (or `cancelled` when the trip is cancelled)
 * - speed in m/s (converted to km/h)
 * - bearing on every vehicle; 0 cannot be told apart from "not set", so 0 → null
 * - origin/destination are the first/last stop listed in the trip update
 */
import { STALE_OBSERVATION_SECONDS, type Departure, type Occupancy, type ServiceAlert, type TransitVehicle, type TripRef } from '@shared/domain'
import { isValidLonLat } from '@shared/geo'
import { isoFromSeconds, isoServiceDate } from '@shared/gtfs-time'
import type { RawAlert, RawStopTime, RawTripDescriptor, RawTripSummary, RawVehiclePosition } from './gtfs-rt'
import { HSL_STATIC, hslRouteId } from './static'

const MODE_LABEL = { bus: 'Bus', tram: 'Tram', metro: 'Metro', train: 'Train', ferry: 'Ferry' } as const

/** Joins a vehicle position to its trip update; null parts make the key unusable. */
export function tripKey(t: { routeId: string | null; directionId: number | null; startDate: string | null; startTime: string | null }): string | null {
  if (!t.routeId || t.directionId === null || !t.startDate || !t.startTime) return null
  return `${t.routeId}|${t.directionId}|${t.startDate}|${t.startTime}`
}

export const hslVehicleId = (vehicleId: string) => `hsl:${vehicleId}`

const OCCUPANCY: Record<string, Occupancy> = {
  EMPTY: 'empty',
  MANY_SEATS_AVAILABLE: 'many_seats_available',
  FEW_SEATS_AVAILABLE: 'few_seats_available',
  STANDING_ROOM_ONLY: 'standing_room_only',
  CRUSHED_STANDING_ROOM_ONLY: 'crushed_standing_room_only',
  FULL: 'full',
  NOT_ACCEPTING_PASSENGERS: 'not_accepting_passengers',
}

const STOP_STATUS = { INCOMING_AT: 'incoming_at', STOPPED_AT: 'stopped_at', IN_TRANSIT_TO: 'in_transit_to' } as const

export function tripRef(t: Pick<RawTripDescriptor, 'tripId' | 'directionId' | 'startDate' | 'startTime' | 'scheduleRelationship'> | RawVehiclePosition): TripRef | null {
  if (!t.startDate && !t.startTime && t.directionId === null && !t.tripId) return null
  return {
    id: t.tripId,
    directionId: t.directionId,
    startDate: t.startDate ? isoServiceDate(t.startDate) : null,
    startTime: t.startTime,
    scheduleRelationship: t.scheduleRelationship,
  }
}

/** Speed in km/h from m/s, one decimal; null for missing or impossible values. */
export function speedKmh(metresPerSecond: number | null): number | null {
  if (metresPerSecond === null || !Number.isFinite(metresPerSecond) || metresPerSecond < 0 || metresPerSecond > 120) return null
  return Math.round(metresPerSecond * 36) / 10
}

/** Heading from a GTFS bearing. 0 is indistinguishable from "not set" in HSL's feed, so it is unknown. */
export function headingOf(bearing: number | null): number | null {
  if (bearing === null || !Number.isFinite(bearing) || bearing <= 0 || bearing >= 360) return null
  return Math.round(bearing)
}

export function toTransitVehicle(raw: RawVehiclePosition, trip: RawTripSummary | null, fetchedAt: string, now: number): TransitVehicle {
  const route = raw.routeId ? HSL_STATIC.route(raw.routeId) : null
  const mode = route?.mode ?? null
  const valid = isValidLonLat(raw.longitude, raw.latitude)
  const observedAt = raw.timestamp !== null ? isoFromSeconds(raw.timestamp) : null
  const cancelled = raw.scheduleRelationship === 'CANCELED' || trip?.scheduleRelationship === 'CANCELED'
  const [operator, number] = raw.vehicleId.includes('/') ? raw.vehicleId.split('/', 2) : [null, raw.vehicleId]
  const routeName = route?.shortName ?? null
  return {
    id: hslVehicleId(raw.vehicleId),
    mode,
    provider: 'hsl',
    providers: [{ provider: 'hsl', id: raw.vehicleId, observedAt }],
    identity: 'single',
    identityNote: null,
    label: mode && routeName ? `${MODE_LABEL[mode]} ${routeName}` : raw.label ? raw.label : `Vehicle ${raw.vehicleId}`,
    vehicleNumber: number ?? null,
    operator: operator ?? null,
    routeId: raw.routeId ? hslRouteId(raw.routeId) : null,
    routeName,
    trip: tripRef(raw),
    latitude: valid ? raw.latitude : null,
    longitude: valid ? raw.longitude : null,
    headingDegrees: valid ? headingOf(raw.bearing) : null,
    speedKmh: speedKmh(raw.speed),
    // HSL's realtime feeds carry no delay: unknown, never on time.
    delaySeconds: null,
    status: cancelled ? 'cancelled' : 'unknown',
    origin: trip?.firstStopId ? HSL_STATIC.stopRef(trip.firstStopId) : null,
    destination: trip?.lastStopId ? HSL_STATIC.stopRef(trip.lastStopId) : null,
    nextStop: raw.stopId ? HSL_STATIC.stopRef(raw.stopId) : null,
    nextStopStatus: raw.currentStatus ? (STOP_STATUS[raw.currentStatus as keyof typeof STOP_STATUS] ?? null) : null,
    occupancy: raw.occupancy ? (OCCUPANCY[raw.occupancy] ?? null) : null,
    observedAt,
    fetchedAt,
    stale: raw.timestamp === null || now - raw.timestamp * 1000 > STALE_OBSERVATION_SECONDS * 1000,
    rail: null,
  }
}

const SEVERITY = { INFO: 'info', WARNING: 'warning', SEVERE: 'severe' } as const

/** Picks `lang`, else Finnish, else the first translation. */
function pick(list: RawAlert['header'], lang: string) {
  return list.find((t) => t.language === lang) ?? list.find((t) => t.language === 'fi') ?? list[0] ?? null
}

export function toServiceAlert(raw: RawAlert, now: number, lang = 'en'): ServiceAlert {
  const nowS = now / 1000
  const periods = raw.activePeriods.length ? raw.activePeriods : [{ start: null, end: null }]
  // GTFS-RT: no period means always active; a missing start or end is open-ended.
  const active = periods.some((p) => (p.start === null || p.start <= nowS) && (p.end === null || nowS < p.end))
  const current = periods.find((p) => (p.start === null || p.start <= nowS) && (p.end === null || nowS < p.end)) ?? periods[0]!
  const header = pick(raw.header, lang)
  const description = pick(raw.description, header?.language ?? lang)
  const modes = new Set(raw.routes.map((r) => HSL_STATIC.route(r)?.mode).filter((m): m is NonNullable<typeof m> => !!m))
  return {
    id: `hsl:${raw.id}`,
    provider: 'hsl',
    severity: raw.severity ? (SEVERITY[raw.severity as keyof typeof SEVERITY] ?? 'unknown') : 'unknown',
    cause: raw.cause,
    effect: raw.effect,
    header: header?.text ?? null,
    description: description?.text ?? null,
    language: header?.language ?? null,
    url: pick(raw.url, lang)?.text ?? null,
    activeFrom: current.start !== null ? isoFromSeconds(current.start) : null,
    activeUntil: current.end !== null ? isoFromSeconds(current.end) : null,
    active,
    routes: raw.routes.map(hslRouteId),
    stops: raw.stops.map((s) => `hsl:${s}`),
    modes: [...modes].sort(),
  }
}

/** A trip-update entry at a stop: realtime predictions only (HSL sends no scheduled times or delays). */
export function toDeparture(raw: RawStopTime, type: 'departure' | 'arrival'): Departure | null {
  const time = type === 'departure' ? (raw.departureTime ?? null) : (raw.arrivalTime ?? null)
  const delay = type === 'departure' ? raw.departureDelay : raw.arrivalDelay
  if (time === null) return null
  const route = HSL_STATIC.route(raw.trip.routeId)
  const estimatedAt = isoFromSeconds(time)
  return {
    type,
    stop: HSL_STATIC.stopRef(raw.stopId),
    routeId: hslRouteId(raw.trip.routeId),
    routeName: route?.shortName ?? null,
    mode: route?.mode ?? null,
    headsign: null,
    trip: tripRef(raw.trip),
    // A delay, when a provider sends one, gives back the timetable time; HSL does not, so it stays unknown.
    scheduledAt: delay !== null ? isoFromSeconds(time - delay) : null,
    estimatedAt,
    delaySeconds: delay,
    realtime: true,
    cancelled: raw.scheduleRelationship === 'SKIPPED' || raw.trip.scheduleRelationship === 'CANCELED',
    source: 'hsl-trip-updates',
  }
}
