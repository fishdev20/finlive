/**
 * HSL realtime data: vehicle positions, trip updates, service alerts and
 * per-stop predictions, each behind its own snapshot cache policy.
 *
 * Trip-update bytes (~770 KB) are held in a memory-only snapshot so that the
 * trip summaries and any per-stop scan within its TTL share one download;
 * only the small normalized results go to the shared (L2) cache.
 */
import type { DataSourceStatus, Departure, ServiceAlert, TransitVehicle } from '@shared/domain'
import type { Snapshot, SnapshotCache } from '../cache/cache'
import { UpstreamError } from '../providers/http'
import type { HslRealtime, HslFeed } from '../providers/hsl/client'
import { FeedDecodeError, parseServiceAlerts, parseStopTimes, parseTripStops, parseTripSummaries, parseVehiclePositions, type Parsed, type RawAlert, type RawStopTime, type RawTripStop, type RawTripSummary, type RawVehiclePosition } from '../providers/hsl/gtfs-rt'
import { toDeparture, toServiceAlert, toTransitVehicle, tripKey } from '../providers/hsl/adapter'
import { HSL_STATIC, fromHslId } from '../providers/hsl/static'
import type { GraphQLClient } from '../providers/digitransit/client'
import { fetchStopDepartures } from '../providers/digitransit/departures'
import { SOURCES, errorMessage, type SourceOutcome } from './sources'

const RAW_TRIP_UPDATES = { key: 'hsl.raw.trip-updates', policy: { ttlSeconds: 15, staleSeconds: 45 } }

/** What happened the last time Digitransit was asked, shared by the isolate's requests for a while. */
const DIGITRANSIT_STATUS = { key: 'digitransit.last-request', seconds: 900 }
export type DigitransitStatus = Pick<DataSourceStatus, 'state' | 'fetchedAt' | 'records' | 'rejectedRecords' | 'error'>

export interface HslVehiclesResult {
  vehicles: TransitVehicle[]
  outcomes: SourceOutcome<unknown>[]
  rejected: number
  /** False when trip updates failed: vehicles are served without origin/destination. */
  tripUpdatesAvailable: boolean
}

export interface DeparturesResult {
  departures: Departure[]
  outcomes: SourceOutcome<unknown>[]
  warnings: string[]
}

export class HslService {
  private readonly realtime: HslRealtime
  private readonly cache: SnapshotCache
  /** Memory-only cache for raw feed bytes (not JSON-serializable, never written to L2). */
  private readonly bytes: SnapshotCache
  private readonly now: () => number
  private readonly digitransit: GraphQLClient | null

  constructor(realtime: HslRealtime, cache: SnapshotCache, bytes: SnapshotCache, now: () => number, digitransit: GraphQLClient | null) {
    this.realtime = realtime
    this.cache = cache
    this.bytes = bytes
    this.now = now
    this.digitransit = digitransit
  }

  private async feed<T>(name: HslFeed, parse: (b: Uint8Array) => T): Promise<T> {
    const raw = await this.realtime.feed(name)
    try {
      return parse(raw)
    } catch (e) {
      if (e instanceof FeedDecodeError) {
        throw new UpstreamError({ kind: 'invalid_response', message: `HSL ${name}: ${e.message}`, url: name, retryable: false, provider: 'HSL', cause: e })
      }
      throw e
    }
  }

  clock() {
    return this.now()
  }

  private rememberDigitransit(status: DigitransitStatus) {
    return this.cache.mark(DIGITRANSIT_STATUS.key, JSON.stringify(status), DIGITRANSIT_STATUS.seconds)
  }

  /** The outcome of the last Digitransit request, or null when there was none in the last 15 minutes. Never sends a request. */
  async digitransitStatus(): Promise<DigitransitStatus | null> {
    const last = await this.cache.peek(DIGITRANSIT_STATUS.key)
    return last ? (JSON.parse(last) as DigitransitStatus) : null
  }

  /** Stops of the vehicle's trip; null when the vehicle's trip cannot be identified. */
  async tripStops(v: TransitVehicle): Promise<Snapshot<Parsed<RawTripStop>> | null> {
    const routeId = v.routeId ? fromHslId(v.routeId) : null
    const { directionId, startDate, startTime } = v.trip ?? { directionId: null, startDate: null, startTime: null }
    const trip = { routeId, directionId, startDate: startDate?.replaceAll('-', '') ?? null, startTime }
    const key = tripKey(trip)
    if (!key) return null
    return this.cache.get<Parsed<RawTripStop>>(`${SOURCES.hslTripStops.id}:${key}`, SOURCES.hslTripStops.policy, async () => parseTripStops((await this.rawTripUpdates()).value, trip as Parameters<typeof parseTripStops>[1]))
  }

  private rawTripUpdates() {
    return this.bytes.get(RAW_TRIP_UPDATES.key, RAW_TRIP_UPDATES.policy, () => this.realtime.feed('tripUpdates'))
  }

  positions(): Promise<Snapshot<Parsed<RawVehiclePosition>>> {
    return this.cache.get(SOURCES.hslVehicles.id, SOURCES.hslVehicles.policy, () => this.feed('vehiclePositions', parseVehiclePositions))
  }

  tripSummaries(): Promise<Snapshot<Parsed<RawTripSummary>>> {
    return this.cache.get(SOURCES.hslTripUpdates.id, SOURCES.hslTripUpdates.policy, async () => {
      const raw = await this.rawTripUpdates()
      try {
        return parseTripSummaries(raw.value)
      } catch (e) {
        throw new UpstreamError({ kind: 'invalid_response', message: `HSL tripUpdates: ${errorMessage(e)}`, url: 'tripUpdates', retryable: false, provider: 'HSL', cause: e })
      }
    })
  }

  /** Vehicles joined with trip updates. Positions are required; trip updates are enrichment. */
  async vehicles(): Promise<HslVehiclesResult> {
    const [pos, trips] = await Promise.allSettled([this.positions(), this.tripSummaries()])
    if (pos.status === 'rejected') throw pos.reason
    const byKey = trips.status === 'fulfilled' ? new Map(trips.value.value.items.map((t) => [tripKey(t), t])) : null
    const now = this.now()
    const vehicles = pos.value.value.items
      .map((raw) => toTransitVehicle(raw, byKey?.get(tripKey(raw)) ?? null, pos.value.fetchedAt, now))
      .sort((a, b) => a.id.localeCompare(b.id))
    return {
      vehicles,
      outcomes: [
        { id: SOURCES.hslVehicles.id, snapshot: pos.value },
        trips.status === 'fulfilled' ? { id: SOURCES.hslTripUpdates.id, snapshot: trips.value } : { id: SOURCES.hslTripUpdates.id, snapshot: null, error: errorMessage(trips.reason) },
      ],
      rejected: pos.value.value.rejected,
      tripUpdatesAvailable: trips.status === 'fulfilled',
    }
  }

  async alerts(lang = 'en'): Promise<{ alerts: ServiceAlert[]; outcome: SourceOutcome<unknown> }> {
    const snap = await this.cache.get<Parsed<RawAlert>>(SOURCES.hslAlerts.id, SOURCES.hslAlerts.policy, () => this.feed('serviceAlerts', parseServiceAlerts))
    const now = this.now()
    const alerts = snap.value.items.map((a) => toServiceAlert(a, now, lang)).sort((a, b) => Number(b.active) - Number(a.active) || a.id.localeCompare(b.id))
    return { alerts, outcome: { id: SOURCES.hslAlerts.id, snapshot: snap } }
  }

  /**
   * Upcoming departures at one HSL stop.
   * With a Digitransit key: scheduled + realtime times, delays and headsigns.
   * Without (or if Digitransit fails): trip-update predictions only — no
   * scheduled times, so no delays; the response says which source it used.
   */
  async departures(stopId: string, limit: number): Promise<DeparturesResult> {
    const gtfsId = fromHslId(stopId)!
    const stop = HSL_STATIC.stopRef(gtfsId)
    const warnings: string[] = []
    const outcomes: SourceOutcome<unknown>[] = []
    if (this.digitransit) {
      try {
        const snap = await this.cache.get(`${SOURCES.digitransitDepartures.id}:${gtfsId}:${limit}`, SOURCES.digitransitDepartures.policy, () =>
          fetchStopDepartures(this.digitransit!, gtfsId, limit, stop),
        )
        // A cache hit says nothing new about the provider; a refresh, or a failed one behind a stale answer, does.
        if (snap.stale || snap.ageSeconds === 0) {
          await this.rememberDigitransit({ state: snap.stale ? 'stale' : 'ok', fetchedAt: snap.fetchedAt, records: snap.value.departures.length, rejectedRecords: snap.value.rejected, error: snap.error })
        }
        if (snap.value.partial) warnings.push(`Digitransit returned a partial response: ${snap.value.errors.join('; ')}`)
        if (snap.value.rejected) warnings.push(`${snap.value.rejected} Digitransit departure record(s) failed validation and were dropped.`)
        return { departures: snap.value.departures, outcomes: [{ id: SOURCES.digitransitDepartures.id, snapshot: snap }], warnings }
      } catch (e) {
        outcomes.push({ id: SOURCES.digitransitDepartures.id, snapshot: null, error: errorMessage(e) })
        await this.rememberDigitransit({ state: 'error', fetchedAt: null, records: null, rejectedRecords: null, error: errorMessage(e) })
        warnings.push(`Digitransit is unavailable (${errorMessage(e)}); showing HSL trip-update predictions without scheduled times or delays.`)
      }
    } else {
      warnings.push('Digitransit is not configured: times are HSL trip-update predictions; scheduled times, delays and headsigns are unavailable.')
    }
    const snap = await this.cache.get<Parsed<RawStopTime>>(`${SOURCES.hslStopTimes.id}:${gtfsId}`, SOURCES.hslStopTimes.policy, async () => parseStopTimes((await this.rawTripUpdates()).value, [gtfsId]))
    const nowS = this.now() / 1000
    const departures = snap.value.items
      .map((s) => toDeparture(s, 'departure'))
      .filter((d): d is Departure => d !== null && Date.parse(d.estimatedAt!) / 1000 >= nowS - 60)
      .sort((a, b) => a.estimatedAt!.localeCompare(b.estimatedAt!) || (a.routeId ?? '').localeCompare(b.routeId ?? ''))
      .slice(0, limit)
    return { departures, outcomes: [{ id: SOURCES.hslStopTimes.id, snapshot: snap }, ...outcomes], warnings }
  }
}
