/**
 * The stop sequence of one vehicle's current trip, from either provider:
 * - Digitraffic: the train's timetable (scheduled, actual and estimated times)
 * - HSL: the trip's GTFS-RT trip update (times only; HSL sends no schedule or delay)
 *
 * `state` says where the vehicle is on the trip. It is null on every stop when
 * the provider does not say (no next stop, or one that is not on the trip).
 */
import type { TimetableEvent, TripStop } from '@shared/domain'
import { isoFromSeconds } from '@shared/gtfs-time'
import type { RawTripStop } from '../providers/hsl/gtfs-rt'
import { HSL_STATIC } from '../providers/hsl/static'

type Unplaced = Omit<TripStop, 'state'>

function place(stops: Unplaced[], next: number | null): TripStop[] {
  return stops.map((s, i) => ({ ...s, state: next === null ? null : i < next ? 'passed' : i === next ? 'next' : 'ahead' }))
}

/** Seconds a prediction may lie in the past and still mark the coming visit of a stop the trip calls at twice. */
const VISIT_GRACE_S = 120

export function hslTripStops(raw: RawTripStop[], nextStopId: string | null, nowSeconds: number): TripStop[] {
  const time = (s: RawTripStop) => s.departureTime ?? s.arrivalTime
  const stops = raw.map((s, i): Unplaced => {
    const t = time(s)
    const delay = s.departureDelay ?? s.arrivalDelay
    return {
      sequence: i + 1,
      stop: HSL_STATIC.stopRef(s.stopId),
      scheduledAt: t !== null && delay !== null ? isoFromSeconds(t - delay) : null,
      estimatedAt: t !== null ? isoFromSeconds(t) : null,
      delaySeconds: delay,
      cancelled: s.scheduleRelationship === 'SKIPPED',
    }
  })
  const visits = stops.flatMap((s, i) => (s.stop.id === nextStopId ? [i] : []))
  const next = visits.find((i) => (time(raw[i]!) ?? 0) >= nowSeconds - VISIT_GRACE_S) ?? visits.at(-1) ?? null
  return place(stops, next)
}

/** One entry per station the train calls at: the departure, or the arrival where there is no departure. */
export function railTripStops(timetable: TimetableEvent[]): TripStop[] {
  const calls: TimetableEvent[] = []
  for (const e of timetable) {
    const last = calls.at(-1)
    if (last && last.station.code === e.station.code && last.type === 'arrival' && e.type === 'departure') calls[calls.length - 1] = e
    else calls.push(e)
  }
  const passed = calls.findLastIndex((e) => e.actualAt !== null)
  const ahead = calls.findIndex((e, i) => i > passed && !e.cancelled)
  return place(
    calls.map((e, i) => ({
      sequence: i + 1,
      stop: { id: `digitraffic-rail:${e.station.code}`, code: e.station.code, name: e.station.name },
      scheduledAt: e.scheduledAt,
      estimatedAt: e.actualAt ?? e.estimatedAt,
      delaySeconds: e.delaySeconds,
      cancelled: e.cancelled,
    })),
    // Every remaining stop done or cancelled: the trip is over, so all stops are behind.
    ahead === -1 ? calls.length : ahead,
  )
}
