/**
 * Conservative identity reconciliation of commuter trains reported by both
 * Digitraffic (national rail) and HSL (regional GTFS-RT).
 *
 * Matching relationship (the only one used to link records):
 *   commuter line letter + exact scheduled origin departure instant
 *   - Digitraffic: `commuterLineID` + the first scheduled timetable row
 *   - HSL: the static route's short name (route type 109) + trip start date/time
 *     (GTFS service-day time, so after-midnight starts like 25:03:00 work)
 * A published timetable gives each line one departure per minute at most, so
 * the key names one train run. Live check on 2026-12-12: 40 of 47 HSL trains
 * matched exactly one Digitraffic train, none ambiguously, median 51 m apart.
 *
 * Proximity and route names are never used to make a link. Distance is only a
 * veto: when both records are positioned and too far apart for the time
 * between their observations, the pair is a `conflict` and kept separate.
 * More than one candidate on either side is `ambiguous` and kept separate.
 * Unmatched records are `single`.
 *
 * Field precedence for a merged train:
 * - identity, label, number, operator, delay, status, origin, destination,
 *   next stop, rail facts: Digitraffic (it has the timetable; HSL sends no delay)
 * - route id/name, trip descriptor, occupancy: HSL
 * - position, speed, heading, observedAt, stale: whichever observation is
 *   newer, all from that same record so they stay mutually consistent
 *   (Digitraffic sends no heading, so a Digitraffic position has heading null)
 */
import type { TransitVehicle } from '@shared/domain'
import { distanceMeters } from '@shared/geo'

export interface RailCandidate {
  vehicle: TransitVehicle
  /** Digitraffic commuterLineID, e.g. "R"; null for long-distance trains. */
  line: string | null
  /** Epoch ms of the first scheduled timetable row. */
  originAt: number | null
}

export interface HslCandidate {
  vehicle: TransitVehicle
  /** Static route short name for a route-type-109 route, e.g. "R"; null otherwise. */
  line: string | null
  /** Epoch ms of the trip's start (service day + start time). */
  startAt: number | null
}

export interface ReconcileOptions {
  /** Distance always tolerated between two observations of one train (GPS, sampling). */
  baseToleranceM?: number
  /** Added per second between the two observations (≈160 km/h). */
  metresPerSecond?: number
}

export interface ReconcileResult {
  vehicles: TransitVehicle[]
  merged: number
  ambiguous: number
  conflict: number
}

const helsinkiTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Helsinki', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const helsinkiDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Helsinki' })

const keyOf = (line: string | null, at: number | null) => (line && at !== null ? `${line.toUpperCase()}|${at}` : null)
const position = (v: TransitVehicle) => (v.latitude !== null && v.longitude !== null ? ([v.longitude, v.latitude] as [number, number]) : null)
const observed = (v: TransitVehicle) => (v.observedAt ? Date.parse(v.observedAt) : null)

export function mergeTrain(rail: TransitVehicle, hsl: TransitVehicle, note: string): TransitVehicle {
  const railAt = observed(rail)
  const hslAt = observed(hsl)
  const useHslPosition = position(hsl) !== null && (position(rail) === null || (hslAt !== null && (railAt === null || hslAt > railAt)))
  const pos = useHslPosition ? hsl : rail
  return {
    ...rail,
    mode: 'train',
    provider: 'digitraffic',
    providers: [...rail.providers, ...hsl.providers],
    identity: 'merged',
    identityNote: note,
    routeId: hsl.routeId,
    routeName: hsl.routeName ?? rail.routeName,
    trip: hsl.trip ?? rail.trip,
    occupancy: hsl.occupancy,
    latitude: pos.latitude,
    longitude: pos.longitude,
    headingDegrees: pos.headingDegrees,
    speedKmh: pos.speedKmh,
    observedAt: pos.observedAt,
    fetchedAt: pos.fetchedAt,
    stale: pos.stale,
  }
}

export function reconcile(rail: RailCandidate[], hsl: HslCandidate[], options: ReconcileOptions = {}): ReconcileResult {
  const base = options.baseToleranceM ?? 3000
  const speed = options.metresPerSecond ?? 45
  const railBy = new Map<string, RailCandidate[]>()
  const hslBy = new Map<string, HslCandidate[]>()
  for (const r of rail) {
    const k = keyOf(r.line, r.originAt)
    if (k) railBy.set(k, [...(railBy.get(k) ?? []), r])
  }
  for (const h of hsl) {
    const k = keyOf(h.line, h.startAt)
    if (k) hslBy.set(k, [...(hslBy.get(k) ?? []), h])
  }

  const replaced = new Map<string, TransitVehicle>() // original id → resulting record
  const dropped = new Set<string>() // HSL ids folded into a merged record
  let merged = 0
  let ambiguous = 0
  let conflict = 0

  for (const [key, hs] of hslBy) {
    const rs = railBy.get(key)
    if (!rs) continue
    const [line, at] = key.split('|') as [string, string]
    const when = `${helsinkiTime.format(new Date(+at))} on ${helsinkiDay.format(new Date(+at))} (Helsinki)`
    if (rs.length !== 1 || hs.length !== 1) {
      const note = `Line ${line} departing ${when}: ${rs.length} Digitraffic and ${hs.length} HSL candidates; not merged because the match is not unique.`
      for (const c of [...rs, ...hs]) {
        replaced.set(c.vehicle.id, { ...c.vehicle, identity: 'ambiguous', identityNote: note })
        ambiguous++
      }
      continue
    }
    const r = rs[0]!.vehicle
    const h = hs[0]!.vehicle
    const pr = position(r)
    const ph = position(h)
    if (pr && ph) {
      const d = distanceMeters(pr, ph)
      const ra = observed(r)
      const ha = observed(h)
      const allowed = base + (ra !== null && ha !== null ? Math.abs(ra - ha) / 1000 : 120) * speed
      if (d > allowed) {
        const note = `Same line ${line} and scheduled departure ${when} for ${r.id} and ${h.id}, but ${Math.round(d / 100) / 10} km apart; kept separate.`
        replaced.set(r.id, { ...r, identity: 'conflict', identityNote: note })
        replaced.set(h.id, { ...h, identity: 'conflict', identityNote: note })
        conflict += 2
        continue
      }
      const note = `Linked to HSL ${h.providers[0]!.id} by line ${line} and scheduled departure ${when}; positions ${Math.round(d)} m apart.`
      replaced.set(r.id, mergeTrain(r, h, note))
    } else {
      replaced.set(r.id, mergeTrain(r, h, `Linked to HSL ${h.providers[0]!.id} by line ${line} and scheduled departure ${when}; not both positioned, so distance was not checked.`))
    }
    dropped.add(h.id)
    merged++
  }

  const vehicles = [
    ...rail.map((r) => replaced.get(r.vehicle.id) ?? r.vehicle),
    ...hsl.filter((h) => !dropped.has(h.vehicle.id)).map((h) => replaced.get(h.vehicle.id) ?? h.vehicle),
  ]
  return { vehicles, merged, ambiguous, conflict }
}
