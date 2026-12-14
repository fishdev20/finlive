/**
 * Network-level metrics, computed from the current snapshots only.
 * No history is stored, so nothing here is a trend.
 *
 * Definitions:
 * - activeVehicles:    trains with a position in the latest positions snapshot
 * - onTime / delayed:  active trains whose current delay is known; delayed when delay ≥ DELAY_THRESHOLD_SECONDS
 * - unknown:           active trains without delay information (not departed yet, provider
 *                      reports unknown delay, or no schedule match). Never counted as on time.
 * - cancelledActive:   active trains whose schedule says cancelled
 * - runningScheduled:  trains Digitraffic reports as running now, with or without a position
 *                      (GraphQL currentlyRunningTrains; REST fallback: runningCurrently in /live-trains)
 * - cancelledScheduled: trains with today's Finnish departure date marked cancelled, all categories
 *                      (GraphQL trainsByDepartureDate). Null on the REST fallback, whose window is not a day.
 * - averageDelaySeconds: mean of max(0, delay) over active trains with known delay
 * - staleVehicles:     active trains whose position is older than STALE_OBSERVATION_SECONDS
 */
import { DELAY_THRESHOLD_SECONDS, type DataSourceStatus, type NetworkSummary, type Vehicle } from '@shared/domain'
import type { RailwayService } from './railway-service'
import { SOURCES, errorMessage, outcomeState, type SourceOutcome } from './sources'
import type { TransportService } from './transport-service'
import { summarizeTransit } from './transport-service'
import type { DigitransitStatus, HslService } from './hsl-service'
import { staticOutcome } from './stop-service'
import { HSL_STATIC } from '../providers/hsl/static'

const TOP_N = 5
const NO_DIGITRANSIT: DigitransitStatus = { state: 'idle', fetchedAt: null, records: null, rejectedRecords: null, error: null }

export function summarize(vehicles: Vehicle[], counts: { runningScheduled: number | null; cancelledScheduled: number | null } | null): NetworkSummary {
  const count = (s: Vehicle['status']) => vehicles.filter((v) => v.status === s).length
  const known = vehicles.filter((v) => v.delaySeconds !== null && v.status !== 'cancelled')
  const types = new Map<string, number>()
  for (const v of vehicles) types.set(v.trainType ?? 'unknown', (types.get(v.trainType ?? 'unknown') ?? 0) + 1)

  return {
    activeVehicles: vehicles.length,
    onTime: count('on_time'),
    delayed: count('delayed'),
    unknown: count('unknown'),
    cancelledActive: count('cancelled'),
    cancelledScheduled: counts?.cancelledScheduled ?? null,
    runningScheduled: counts?.runningScheduled ?? null,
    averageDelaySeconds: known.length
      ? Math.round(known.reduce((sum, v) => sum + Math.max(0, v.delaySeconds!), 0) / known.length)
      : null,
    delayThresholdSeconds: DELAY_THRESHOLD_SECONDS,
    byType: [...types].map(([trainType, n]) => ({ trainType, count: n })).sort((a, b) => b.count - a.count || a.trainType.localeCompare(b.trainType)),
    fastest: vehicles
      .filter((v) => v.speedKmh !== null && !v.stale)
      .sort((a, b) => b.speedKmh! - a.speedKmh! || a.id.localeCompare(b.id))
      .slice(0, TOP_N),
    mostDelayed: known
      .filter((v) => v.delaySeconds! > 0)
      .sort((a, b) => b.delaySeconds! - a.delaySeconds! || a.id.localeCompare(b.id))
      .slice(0, TOP_N),
    latestObservationAt: vehicles.reduce<string | null>((m, v) => (!m || v.observedAt > m ? v.observedAt : m), null),
    staleVehicles: vehicles.filter((v) => v.stale).length,
  }
}

export class NetworkService {
  private readonly railway: RailwayService
  private readonly transport: TransportService
  private readonly hsl: HslService

  constructor(railway: RailwayService, transport: TransportService, hsl: HslService) {
    this.railway = railway
    this.transport = transport
    this.hsl = hsl
  }

  async summary() {
    const result = await this.railway.vehicles()
    return { summary: summarize(result.vehicles, result.counts), result }
  }

  /**
   * Multimodal statistics over every provider. Partial: a failing provider is
   * reported in byProvider/warnings instead of failing the summary.
   */
  async transit() {
    const [unified, alerts] = await Promise.allSettled([this.transport.vehicles(), this.hsl.alerts()])
    if (unified.status === 'rejected') throw unified.reason
    const active = alerts.status === 'fulfilled' ? alerts.value.alerts.filter((a) => a.active).length : null
    const warnings = [...unified.value.warnings]
    if (alerts.status === 'rejected') warnings.push(`HSL service alerts are unavailable (${errorMessage(alerts.reason)}); active disruptions are unknown.`)
    const outcomes: SourceOutcome<unknown>[] = [
      ...unified.value.outcomes,
      alerts.status === 'fulfilled' ? alerts.value.outcome : { id: SOURCES.hslAlerts.id, snapshot: null, error: errorMessage(alerts.reason) },
    ]
    return { summary: summarizeTransit(unified.value, active), outcomes, warnings, unified: unified.value }
  }

  /**
   * Observed availability: what happened when the sources behind the vehicle
   * lists were last requested. Reuses those snapshots; never triggers the
   * railway REST fallback feeds on its own.
   */
  async sources(digitransitConfigured = false): Promise<DataSourceStatus[]> {
    const [rail, hslVehicles, alerts] = await Promise.allSettled([this.railway.vehicles(), this.hsl.vehicles(), this.hsl.alerts()])
    const outcomes: SourceOutcome<unknown>[] = []
    if (rail.status === 'fulfilled') outcomes.push(...rail.value.outcomes)
    else outcomes.push({ id: SOURCES.vehicles.id, snapshot: null, error: errorMessage(rail.reason) })
    if (hslVehicles.status === 'fulfilled') outcomes.push(...hslVehicles.value.outcomes)
    else outcomes.push({ id: SOURCES.hslVehicles.id, snapshot: null, error: errorMessage(hslVehicles.reason) })
    outcomes.push(alerts.status === 'fulfilled' ? alerts.value.outcome : { id: SOURCES.hslAlerts.id, snapshot: null, error: errorMessage(alerts.reason) })
    outcomes.push(staticOutcome())

    const stats = (o: SourceOutcome<unknown>): [number | null, number | null] => {
      if (o.id === SOURCES.hslStatic.id) return [HSL_STATIC.routes.length + HSL_STATIC.stops.length, null]
      const v = o.snapshot?.value as { items?: unknown[]; locations?: unknown[]; trains?: unknown[]; rejected?: number } | undefined
      if (!v) return [null, null]
      return [(v.locations ?? v.items ?? v.trains)?.length ?? null, v.rejected ?? null]
    }
    const meta = Object.values(SOURCES)
    const list: DataSourceStatus[] = outcomes.map((o) => {
      const m = meta.find((x) => x.id === o.id)!
      const [records, rejected] = stats(o)
      return {
        id: m.id,
        name: m.name,
        provider: o.id.startsWith('hsl.') ? 'HSL' : 'Digitraffic (Fintraffic)',
        endpoint: m.endpoint,
        state: outcomeState(o),
        fetchedAt: o.snapshot?.fetchedAt ?? null,
        ageSeconds: o.snapshot?.ageSeconds ?? null,
        ttlSeconds: m.policy.ttlSeconds,
        records,
        rejectedRecords: rejected,
        error: o.snapshot ? o.snapshot.error : o.error,
      }
    })
    const d = SOURCES.digitransitDepartures
    // Asked for one stop at a time, only when someone opens that stop, so this reports the last such request.
    const last: DigitransitStatus = !digitransitConfigured
      ? { ...NO_DIGITRANSIT, state: 'disabled', error: 'Not configured: set the DIGITRANSIT_SUBSCRIPTION_KEY secret. Stop departures use HSL trip updates meanwhile.' }
      : ((await this.hsl.digitransitStatus()) ?? NO_DIGITRANSIT)
    list.push({
      id: d.id,
      name: d.name,
      provider: 'Digitransit (HSL)',
      endpoint: d.endpoint,
      state: last.state,
      fetchedAt: last.fetchedAt,
      ageSeconds: last.fetchedAt ? Math.max(0, Math.round((this.hsl.clock() - Date.parse(last.fetchedAt)) / 1000)) : null,
      ttlSeconds: d.policy.ttlSeconds,
      records: last.records,
      rejectedRecords: last.rejectedRecords,
      error: last.error,
    })
    return list
  }
}
