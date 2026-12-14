/**
 * Unified stops: HSL stops (static GTFS index, bundled) and Digitraffic
 * passenger stations, with spatial queries and upcoming departures.
 *
 * Rail stations are only loaded when a query can include them (provider
 * digitraffic, or mode train, or no filter). HSL stops cost no request.
 */
import { DEFAULT_RADIUS_METERS, inBBox, type Departure, type Stop, type StopsQuery } from '@shared/domain'
import { distanceMeters, type LonLat } from '@shared/geo'
import { HSL_STATIC, fromHslId } from '../providers/hsl/static'
import type { HslService } from './hsl-service'
import type { StationService } from './station-service'
import { SOURCES, type SourceOutcome } from './sources'

export const RAIL_STOP_PREFIX = 'digitraffic-rail:'

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')

export interface StopMatch {
  stop: Stop
  distanceMeters: number | null
}

export interface StopsResult {
  matched: StopMatch[]
  outcomes: SourceOutcome<unknown>[]
  warnings: string[]
}

export class StopService {
  private readonly stations: StationService
  private readonly hsl: HslService

  constructor(stations: StationService, hsl: HslService) {
    this.stations = stations
    this.hsl = hsl
  }

  /** Passenger stations as unified stops; null with the error when metadata is unavailable. */
  private async railStops(): Promise<{ stops: Stop[] | null; outcome: SourceOutcome<unknown> }> {
    const outcome = await this.stations.outcome()
    if (!outcome.snapshot) return { stops: null, outcome }
    const stops = outcome.snapshot.value.items
      .filter((s) => s.passengerTraffic)
      .map(
        (s): Stop => ({
          id: RAIL_STOP_PREFIX + s.code,
          provider: 'digitraffic',
          code: s.code,
          name: s.name,
          latitude: s.latitude,
          longitude: s.longitude,
          modes: ['train'],
          routes: [],
          platform: null,
          parentStation: null,
        }),
      )
    return { stops, outcome }
  }

  async search(q: StopsQuery): Promise<StopsResult> {
    const ids = q.id ? new Set(q.id) : null
    const wantRail = (!ids || q.id!.some(isRailStop)) && (!q.provider || q.provider.includes('digitraffic')) && (!q.mode || q.mode.includes('train')) && !q.route
    const wantHsl = !q.provider || q.provider.includes('hsl')
    const outcomes: SourceOutcome<unknown>[] = []
    const warnings: string[] = []
    let all: Stop[] = []
    if (wantHsl) {
      all = all.concat(HSL_STATIC.stops)
      outcomes.push(staticOutcome())
    }
    if (wantRail) {
      const r = await this.railStops()
      outcomes.push(r.outcome)
      if (r.stops) all = all.concat(r.stops)
      else warnings.push(`Railway station metadata is unavailable (${r.outcome.snapshot ? '' : (r.outcome as { error: string }).error}); railway stations are missing.`)
    }
    const center: LonLat | null = q.lat !== undefined && q.lon !== undefined ? [q.lon, q.lat] : null
    const radius = q.radius ?? DEFAULT_RADIUS_METERS
    const needle = q.search ? fold(q.search) : null
    const routes = q.route?.map((r) => r.toLowerCase())
    const routeIds = routes ? new Set(HSL_STATIC.routes.filter((r) => routes.includes(r.shortName.toLowerCase()) || routes.includes(r.id.toLowerCase()) || routes.includes(r.routeId.toLowerCase())).map((r) => r.id)) : null
    const matched: StopMatch[] = []
    for (const s of all) {
      if (ids && !ids.has(s.id)) continue
      if (q.mode && !s.modes.some((m) => q.mode!.includes(m))) continue
      if (routeIds && !s.routes.some((r) => routeIds.has(r))) continue
      if (q.bbox && !inBBox(s.longitude, s.latitude, q.bbox)) continue
      let d: number | null = null
      if (center) {
        d = Math.round(distanceMeters(center, [s.longitude, s.latitude]))
        if (d > radius) continue
      }
      if (needle && !(fold(s.name).includes(needle) || (s.code && fold(s.code) === needle) || s.id.toLowerCase() === needle)) continue
      matched.push({ stop: s, distanceMeters: d })
    }
    matched.sort((a, b) => (center ? a.distanceMeters! - b.distanceMeters! : 0) || a.stop.name.localeCompare(b.stop.name, 'fi') || a.stop.id.localeCompare(b.stop.id))
    return { matched, outcomes, warnings }
  }

  async get(id: string): Promise<{ stop: Stop | null; outcomes: SourceOutcome<unknown>[] }> {
    if (id.startsWith('hsl:')) return { stop: HSL_STATIC.stop(id), outcomes: [staticOutcome()] }
    const r = await this.railStops()
    if (!r.stops) throw new Error((r.outcome as { error: string }).error)
    return { stop: r.stops.find((s) => s.id === id) ?? null, outcomes: [r.outcome] }
  }

  async departures(stop: Stop, limit: number): Promise<{ departures: Departure[]; outcomes: SourceOutcome<unknown>[]; warnings: string[] }> {
    if (stop.provider === 'hsl') return this.hsl.departures(stop.id, limit)
    const code = stop.code!
    {
      const board = await this.stations.board(code, limit)
      const ref = { id: stop.id, code, name: stop.name }
      const departures = board.value.departures.map(
        (d): Departure => ({
          type: 'departure',
          stop: ref,
          routeId: null,
          routeName: d.commuterLine ?? [d.trainType, d.trainNumber].filter(Boolean).join(' '),
          mode: 'train',
          headsign: d.destination?.name ?? d.destination?.code ?? null,
          trip: { id: d.trainId, directionId: null, startDate: d.departureDate, startTime: null, scheduleRelationship: null },
          scheduledAt: d.scheduledAt,
          estimatedAt: d.actualAt ?? d.estimatedAt,
          delaySeconds: d.delaySeconds,
          realtime: d.actualAt !== null || d.estimatedAt !== null,
          cancelled: d.cancelled,
          source: 'digitraffic',
        }),
      )
      return { departures, outcomes: [{ id: SOURCES.stationBoard.id, snapshot: board }], warnings: [] }
    }
  }
}

/** The bundled static HSL index as a source: "stale" once the GTFS feed's validity has ended. */
export function staticOutcome(now = Date.now()): SourceOutcome<unknown> {
  const builtAt = HSL_STATIC.builtAt
  const fetchedAt = new Date(`${builtAt}T00:00:00Z`).toISOString()
  const validTo = HSL_STATIC.validTo
  const expired = validTo ? now > Date.parse(`${validTo.slice(0, 4)}-${validTo.slice(4, 6)}-${validTo.slice(6, 8)}T23:59:59Z`) : false
  return {
    id: SOURCES.hslStatic.id,
    snapshot: {
      value: null,
      fetchedAt,
      ageSeconds: Math.max(0, Math.round((now - Date.parse(fetchedAt)) / 1000)),
      stale: expired,
      error: expired ? `HSL static GTFS expired on ${validTo}; rebuild with scripts/build-hsl-static.mjs` : null,
    },
  }
}

export const isRailStop = (id: string) => id.startsWith(RAIL_STOP_PREFIX)
export const railCode = (id: string) => id.slice(RAIL_STOP_PREFIX.length)
export { fromHslId }
