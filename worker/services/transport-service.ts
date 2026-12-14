/**
 * Unified multimodal vehicles: Digitraffic rail + HSL, reconciled, filtered,
 * spatially queried, sorted and summarized.
 *
 * - Only the providers a query can need are fetched (mode=bus never touches
 *   Digitraffic; provider=digitraffic never touches HSL).
 * - Providers are fetched concurrently and fail independently: a failing HSL
 *   feed leaves rail working, and the response lists the failure as a source
 *   error and a warning. Only when every needed provider fails is it an error.
 * - Commuter trains seen by both providers are reconciled (reconcile.ts) when
 *   both were fetched; a merged train counts once in statistics.
 */
import {
  DELAY_THRESHOLD_SECONDS,
  inBBox,
  type ProviderId,
  type TransitNetworkSummary,
  type TransitVehicle,
  type TripStop,
  type TransportMode,
  type Vehicle,
  type VehiclesQuery,
} from '@shared/domain'
import { boundsOf, distanceMeters, type LonLat } from '@shared/geo'
import { gtfsInstant } from '@shared/gtfs-time'
import type { RailwayService, VehiclesResult } from './railway-service'
import type { HslService, HslVehiclesResult } from './hsl-service'
import { reconcile } from './reconcile'
import { hslTripStops, railTripStops } from './trip-stops'
import { SOURCES, errorMessage, outcomeState, type SourceOutcome } from './sources'

export const MODE_ORDER: Array<TransportMode | null> = ['train', 'metro', 'tram', 'bus', 'ferry', null]

const railStopId = (code: string) => `digitraffic-rail:${code}`
const helsinkiClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Helsinki', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })

/** Phase 1 rail vehicle → unified contract (no field invented: Digitraffic sends no heading or occupancy). */
export function railToTransit(v: Vehicle, originScheduledAt: string | null): TransitVehicle {
  const number = Number(v.vehicleNumber)
  const ref = (s: Vehicle['origin']) => (s ? { id: railStopId(s.code), code: s.code, name: s.name } : null)
  return {
    id: v.id,
    mode: 'train',
    provider: 'digitraffic',
    providers: [{ provider: 'digitraffic', id: `${v.departureDate}/${v.vehicleNumber}`, observedAt: v.observedAt }],
    identity: 'single',
    identityNote: null,
    label: ['Train', v.commuterLine ?? v.trainType, v.vehicleNumber].filter(Boolean).join(' '),
    vehicleNumber: v.vehicleNumber,
    operator: v.operator,
    routeId: null,
    routeName: v.commuterLine,
    trip: v.departureDate
      ? {
          id: null,
          directionId: null,
          startDate: v.departureDate,
          startTime: originScheduledAt ? helsinkiClock.format(new Date(originScheduledAt)) : null,
          scheduleRelationship: null,
        }
      : null,
    latitude: v.latitude,
    longitude: v.longitude,
    headingDegrees: null,
    speedKmh: v.speedKmh,
    delaySeconds: v.delaySeconds,
    status: v.status,
    origin: ref(v.origin),
    destination: ref(v.destination),
    nextStop: ref(v.nextStation),
    nextStopStatus: null,
    occupancy: null,
    observedAt: v.observedAt,
    fetchedAt: v.fetchedAt,
    stale: v.stale,
    rail: v.departureDate
      ? { departureDate: v.departureDate, trainNumber: number, trainType: v.trainType, trainCategory: v.trainCategory, commuterLine: v.commuterLine }
      : null,
  }
}

export interface Scope {
  modes?: TransportMode[]
  providers?: ProviderId[]
}

export interface UnifiedResult {
  vehicles: TransitVehicle[]
  outcomes: SourceOutcome<unknown>[]
  warnings: string[]
  /** The entry of `warnings` about possible duplicate commuter trains. It is about the list, not about any one vehicle. */
  duplicatesWarning: string | null
  identity: { merged: number; ambiguous: number; conflict: number }
  byProvider: TransitNetworkSummary['byProvider']
  latestObservationAt: string | null
}

/** Canonical id of one provider record: `hsl:90/1099`, `digitraffic-rail:2026-12-11:1632`. */
export const canonicalOf = (p: TransitVehicle['providers'][number]) => (p.provider === 'hsl' ? `hsl:${p.id}` : `digitraffic-rail:${p.id.replace('/', ':')}`)

export const position = (v: TransitVehicle): LonLat | null => (v.latitude !== null && v.longitude !== null ? [v.longitude, v.latitude] : null)

export function needs(scope: Scope) {
  const wantsProvider = (p: ProviderId) => !scope.providers || scope.providers.includes(p)
  return {
    rail: wantsProvider('digitraffic') && (!scope.modes || scope.modes.includes('train')),
    hsl: wantsProvider('hsl'),
  }
}

export class TransportService {
  private readonly railway: RailwayService
  private readonly hsl: HslService

  constructor(railway: RailwayService, hsl: HslService) {
    this.railway = railway
    this.hsl = hsl
  }

  async vehicles(scope: Scope = {}): Promise<UnifiedResult> {
    const need = needs(scope)
    const [rail, hsl] = await Promise.allSettled([
      need.rail ? this.railway.vehicles() : Promise.resolve(null),
      need.hsl ? this.hsl.vehicles() : Promise.resolve(null),
    ])
    const railOk: VehiclesResult | null = rail.status === 'fulfilled' ? rail.value : null
    const hslOk: HslVehiclesResult | null = hsl.status === 'fulfilled' ? hsl.value : null
    const failed = [need.rail && !railOk ? rail : null, need.hsl && !hslOk ? hsl : null].filter((x): x is PromiseRejectedResult => x?.status === 'rejected')
    if ((need.rail || need.hsl) && !railOk && !hslOk) throw failed[0]?.reason ?? new Error('No provider available')

    const warnings: string[] = []
    let duplicatesWarning: string | null = null
    const outcomes: SourceOutcome<unknown>[] = []
    if (railOk) outcomes.push(...railOk.outcomes)
    else if (need.rail) {
      outcomes.push({ id: SOURCES.vehicles.id, snapshot: null, error: errorMessage((rail as PromiseRejectedResult).reason) })
      warnings.push(`Digitraffic railway data is unavailable (${errorMessage((rail as PromiseRejectedResult).reason)}); trains are missing from this response.`)
    }
    if (hslOk) {
      outcomes.push(...hslOk.outcomes)
      if (!hslOk.tripUpdatesAvailable) warnings.push('HSL trip updates are unavailable: HSL vehicles have no origin or destination in this response.')
    } else if (need.hsl) {
      outcomes.push({ id: SOURCES.hslVehicles.id, snapshot: null, error: errorMessage((hsl as PromiseRejectedResult).reason) })
      warnings.push(`HSL realtime data is unavailable (${errorMessage((hsl as PromiseRejectedResult).reason)}); buses, trams, metro and ferries are missing from this response.`)
    }
    for (const o of outcomes) if (o.snapshot?.stale) warnings.push(`${o.id} is stale: served from a snapshot ${Math.round(o.snapshot.ageSeconds)} s old because refreshing failed.`)

    const railVehicles = railOk ? railOk.vehicles.map((v) => railToTransit(v, railOk.originScheduledAt.get(v.id) ?? null)) : []
    const hslVehicles = hslOk ? hslOk.vehicles : []
    let vehicles: TransitVehicle[]
    let identity = { merged: 0, ambiguous: 0, conflict: 0 }
    if (railOk && hslOk) {
      const r = reconcile(
        railVehicles.map((v) => ({ vehicle: v, line: v.rail?.commuterLine ?? null, originAt: railOk.originScheduledAt.has(v.id) ? Date.parse(railOk.originScheduledAt.get(v.id)!) : null })),
        hslVehicles.map((v) => ({
          vehicle: v,
          line: v.mode === 'train' ? v.routeName : null,
          startAt: v.mode === 'train' && v.trip?.startDate && v.trip.startTime ? gtfsInstant(v.trip.startDate, v.trip.startTime) : null,
        })),
      )
      vehicles = r.vehicles
      identity = { merged: r.merged, ambiguous: r.ambiguous, conflict: r.conflict }
      if (r.ambiguous || r.conflict) duplicatesWarning = `${r.ambiguous + r.conflict} commuter-train record(s) could not be matched safely across providers and may describe the same train (see identity on each record).`
      if (duplicatesWarning) warnings.push(duplicatesWarning)
    } else {
      vehicles = [...railVehicles, ...hslVehicles]
    }

    const stateOf = (id: string) => {
      const o = outcomes.find((x) => x.id === id)
      return o ? outcomeState(o) : 'error'
    }
    const byProvider: TransitNetworkSummary['byProvider'] = []
    if (need.rail) {
      byProvider.push({
        provider: 'digitraffic',
        records: railVehicles.length,
        positioned: railVehicles.filter((v) => position(v)).length,
        rejected: null,
        state: railOk ? (stateOf(railOk.basis === 'graphql' ? SOURCES.vehicles.id : SOURCES.locations.id) as 'ok' | 'stale' | 'error') : 'error',
      })
    }
    if (need.hsl) {
      byProvider.push({
        provider: 'hsl',
        records: hslVehicles.length,
        positioned: hslVehicles.filter((v) => position(v)).length,
        rejected: hslOk?.rejected ?? null,
        state: hslOk ? (stateOf(SOURCES.hslVehicles.id) as 'ok' | 'stale' | 'error') : 'error',
      })
    }
    const latestObservationAt = vehicles.reduce<string | null>((m, v) => (v.observedAt && (!m || v.observedAt > m) ? v.observedAt : m), null)
    return { vehicles, outcomes, warnings, duplicatesWarning, identity, byProvider, latestObservationAt }
  }

  /** A vehicle by canonical id, or by the id of a provider record merged into it. */
  async vehicle(id: string) {
    const isHsl = id.startsWith('hsl:')
    // An HSL commuter train may be merged into a rail id, so trains need both providers.
    const r = await this.vehicles(isHsl ? {} : { providers: ['digitraffic', 'hsl'], modes: ['train'] })
    const direct = r.vehicles.find((v) => v.id === id)
    const alias = direct ? null : r.vehicles.find((v) => v.providers.some((p) => canonicalOf(p) === id))
    return { vehicle: direct ?? alias ?? null, aliasOf: alias ? alias.id : null, result: r }
  }

  /**
   * Stops of the vehicle's current trip. A train's come from its Digitraffic
   * timetable, also when merged, because only that has scheduled times; other
   * vehicles' from the HSL trip update. Enrichment: a failure is a warning.
   */
  async tripStops(v: TransitVehicle): Promise<{ stops: TripStop[] | null; source: 'digitraffic' | 'hsl-trip-updates' | null; outcomes: SourceOutcome<unknown>[]; warnings: string[] }> {
    const none = { stops: null, source: null, outcomes: [], warnings: [] }
    if (v.rail) {
      try {
        const { train, outcomes } = await this.railway.train(v.rail.departureDate, v.rail.trainNumber)
        // Only the timetable was used: the train's own position and station names are already among the vehicle's sources.
        return train?.timetable.length ? { stops: railTripStops(train.timetable), source: 'digitraffic', outcomes: outcomes.slice(0, 1), warnings: [] } : none
      } catch (e) {
        return { ...none, outcomes: [{ id: SOURCES.train.id, snapshot: null, error: errorMessage(e) }], warnings: [`The timetable of this train is unavailable (${errorMessage(e)}).`] }
      }
    }
    try {
      const snap = await this.hsl.tripStops(v)
      if (!snap) return none
      const outcomes = [{ id: SOURCES.hslTripStops.id, snapshot: snap }]
      return snap.value.items.length
        ? { stops: hslTripStops(snap.value.items, v.nextStop?.id ?? null, this.hsl.clock() / 1000), source: 'hsl-trip-updates', outcomes, warnings: [] }
        : { ...none, outcomes }
    } catch (e) {
      return { ...none, outcomes: [{ id: SOURCES.hslTripStops.id, snapshot: null, error: errorMessage(e) }], warnings: [`The stops of this trip are unavailable (${errorMessage(e)}).`] }
    }
  }
}

// ---- filtering, sorting, statistics --------------------------------------------------------

export interface Matched {
  vehicle: TransitVehicle
  distanceMeters: number | null
}

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')

function matchesRoute(v: TransitVehicle, routes: string[]) {
  return routes.some((r) => {
    const x = r.toLowerCase()
    return v.routeId?.toLowerCase() === x || v.routeId?.toLowerCase() === `hsl:${x}` || v.routeName?.toLowerCase() === x || v.rail?.commuterLine?.toLowerCase() === x
  })
}

export function filterVehicles(vehicles: TransitVehicle[], q: VehiclesQuery): Matched[] {
  const center: LonLat | null = q.lat !== undefined && q.lon !== undefined ? [q.lon, q.lat] : null
  const radius = q.radius ?? 1000
  const search = q.search ? fold(q.search) : null
  const out: Matched[] = []
  for (const v of vehicles) {
    if (q.mode && !(v.mode && q.mode.includes(v.mode))) continue
    if (q.provider && !v.providers.some((p) => q.provider!.includes(p.provider))) continue
    if (q.route && !matchesRoute(v, q.route)) continue
    if (q.operator && v.operator?.toLowerCase() !== q.operator.toLowerCase()) continue
    if (q.status && !q.status.includes(v.status)) continue
    // Unknown speed or delay never satisfies a numeric filter.
    if (q.minSpeed !== undefined && (v.speedKmh === null || v.speedKmh < q.minSpeed)) continue
    if (q.maxSpeed !== undefined && (v.speedKmh === null || v.speedKmh > q.maxSpeed)) continue
    if (q.minDelay !== undefined && (v.delaySeconds === null || v.delaySeconds < q.minDelay)) continue
    const p = position(v)
    if (q.bbox && !(p && inBBox(p[0], p[1], q.bbox))) continue
    let distance: number | null = null
    if (center) {
      if (!p) continue
      distance = Math.round(distanceMeters(center, p))
      if (distance > radius) continue
    }
    if (search) {
      const hay = [v.label, v.vehicleNumber, v.routeName, v.id, v.origin?.name, v.destination?.name, v.nextStop?.name, v.destination?.code, v.nextStop?.code]
      if (!hay.some((h) => h && fold(h).includes(search))) continue
    }
    out.push({ vehicle: v, distanceMeters: distance })
  }
  return sortVehicles(out, q.sort ?? (center ? 'distance' : 'default'))
}

const modeRank = (m: TransportMode | null) => MODE_ORDER.indexOf(m)

export function sortVehicles(list: Matched[], sort: NonNullable<VehiclesQuery['sort']>): Matched[] {
  const byDefault = (a: Matched, b: Matched) => modeRank(a.vehicle.mode) - modeRank(b.vehicle.mode) || a.vehicle.id.localeCompare(b.vehicle.id)
  // Nulls (unknown) always sort last, then the deterministic default order.
  const desc = (k: (v: TransitVehicle) => number | null) => (a: Matched, b: Matched) => {
    const x = k(a.vehicle)
    const y = k(b.vehicle)
    if (x === null && y === null) return byDefault(a, b)
    if (x === null) return 1
    if (y === null) return -1
    return y - x || byDefault(a, b)
  }
  const cmp =
    sort === 'delay'
      ? desc((v) => v.delaySeconds)
      : sort === 'speed'
        ? desc((v) => v.speedKmh)
        : sort === 'observed'
          ? desc((v) => (v.observedAt ? Date.parse(v.observedAt) : null))
          : sort === 'distance'
            ? (a: Matched, b: Matched) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity) || byDefault(a, b)
            : byDefault
  return [...list].sort(cmp)
}

/**
 * Network statistics over unified vehicles. Denominators:
 * - vehicles: unified records after reconciliation (a merged train counts once)
 * - byMode: every unified record by mode (null = mode unknown)
 * - delay.known/unknown: vehicles whose delay is / is not known; onTime + delayed = known minus cancelled
 * - coverage: bounding box of positioned vehicles
 */
export function summarizeTransit(r: UnifiedResult, activeDisruptions: number | null): TransitNetworkSummary {
  const counts = new Map<TransportMode | null, number>()
  for (const v of r.vehicles) counts.set(v.mode, (counts.get(v.mode) ?? 0) + 1)
  const known = r.vehicles.filter((v) => v.delaySeconds !== null && v.status !== 'cancelled')
  const positioned = r.vehicles.map(position).filter((p): p is LonLat => p !== null)
  return {
    vehicles: r.vehicles.length,
    byMode: MODE_ORDER.filter((m) => counts.has(m)).map((m) => ({ mode: m, count: counts.get(m)! })),
    byProvider: r.byProvider,
    identity: r.identity,
    delay: {
      known: known.length,
      unknown: r.vehicles.filter((v) => v.delaySeconds === null && v.status !== 'cancelled').length,
      onTime: known.filter((v) => v.delaySeconds! < DELAY_THRESHOLD_SECONDS).length,
      delayed: known.filter((v) => v.delaySeconds! >= DELAY_THRESHOLD_SECONDS).length,
    },
    coverage: boundsOf(positioned),
    activeDisruptions,
    staleVehicles: r.vehicles.filter((v) => v.stale).length,
    latestObservationAt: r.latestObservationAt,
  }
}
