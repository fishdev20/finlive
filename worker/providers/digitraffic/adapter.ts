/**
 * Translates validated Digitraffic records into FinLive domain models.
 * The only place that knows both shapes.
 */
import {
  DELAY_THRESHOLD_SECONDS,
  STALE_OBSERVATION_SECONDS,
  type BoardEntry,
  type OperationalStatus,
  type Position,
  type Station,
  type StationRef,
  type TimetableEvent,
  type Train,
  type Vehicle,
} from '@shared/domain'
import type { DtStation, DtTimeTableRow, DtTrain, DtTrainLocation } from './schemas'

export const PROVIDER_ID = 'digitraffic-rail'

/** Rail vehicle identity: departure date + train number, provider-prefixed. */
export const trainId = (departureDate: string, trainNumber: number) => `${PROVIDER_ID}:${departureDate}:${trainNumber}`

export type StationNames = (code: string) => string | null

const seconds = (later: string, earlier: string) => Math.round((Date.parse(later) - Date.parse(earlier)) / 1000)

export function stationRef(code: string | undefined | null, names: StationNames): StationRef | null {
  return code ? { code, name: names(code) } : null
}

export function isStale(observedAt: string, now: number) {
  return now - Date.parse(observedAt) > STALE_OBSERVATION_SECONDS * 1000
}

export function classify(cancelled: boolean, delaySeconds: number | null): OperationalStatus {
  if (cancelled) return 'cancelled'
  if (delaySeconds === null) return 'unknown'
  return delaySeconds >= DELAY_THRESHOLD_SECONDS ? 'delayed' : 'on_time'
}

/** Index of the last row with an actual time, or -1 if the train has not reported any. */
function lastActualIndex(rows: DtTimeTableRow[]) {
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.actualTime) return i
  return -1
}

/**
 * Current delay: actual − scheduled at the most recent row with an actual time.
 * Null when no row has an actual time yet, or the provider flags that row's delay as unknown.
 * Missing information is never treated as zero delay.
 */
export function currentDelaySeconds(rows: DtTimeTableRow[]): number | null {
  const i = lastActualIndex(rows)
  if (i < 0) return null
  const row = rows[i]!
  if (row.unknownDelay) return null
  return seconds(row.actualTime!, row.scheduledTime)
}

/** First upcoming stop after the last reported row. */
export function nextStopRow(rows: DtTimeTableRow[]): DtTimeTableRow | null {
  for (let i = lastActualIndex(rows) + 1; i < rows.length; i++) {
    const r = rows[i]!
    if (r.trainStopping && !r.cancelled && r.commercialStop !== false) return r
  }
  return null
}

/**
 * Train facts that do not need the full timetable; cached in the schedule snapshot.
 * `originScheduledAt` (first scheduled timetable row) is internal: it links a
 * commuter train to its HSL record (services/reconcile.ts) and is not part of
 * the public Train contract.
 */
export type TrainSummary = Omit<Train, 'position' | 'timetable' | 'routeStations'> & { originScheduledAt: string | null }

export function summarizeTrain(t: DtTrain, names: StationNames): TrainSummary {
  const rows = t.timeTableRows
  const delaySeconds = currentDelaySeconds(rows)
  const cancelled = t.cancelled ?? false
  return {
    id: trainId(t.departureDate, t.trainNumber),
    provider: PROVIDER_ID,
    mode: 'train',
    trainNumber: t.trainNumber,
    departureDate: t.departureDate,
    trainType: t.trainType ?? null,
    trainCategory: t.trainCategory ?? null,
    commuterLine: t.commuterLineID || null,
    operator: t.operatorShortCode ?? null,
    cancelled,
    runningCurrently: t.runningCurrently ?? false,
    origin: stationRef(rows[0]?.stationShortCode, names),
    destination: stationRef(rows.at(-1)?.stationShortCode, names),
    nextStation: stationRef(nextStopRow(rows)?.stationShortCode, names),
    delaySeconds,
    status: classify(cancelled, delaySeconds),
    originScheduledAt: rows[0]?.scheduledTime ?? null,
  }
}

export function toTimetableEvent(r: DtTimeTableRow, names: StationNames): TimetableEvent {
  const actualAt = r.actualTime ?? null
  const estimatedAt = r.liveEstimateTime ?? null
  const reference = actualAt ?? estimatedAt
  return {
    station: { code: r.stationShortCode, name: names(r.stationShortCode) },
    type: r.type === 'ARRIVAL' ? 'arrival' : 'departure',
    scheduledAt: r.scheduledTime,
    actualAt,
    estimatedAt,
    delaySeconds: reference && !r.unknownDelay ? seconds(reference, r.scheduledTime) : null,
    track: r.commercialTrack || null,
    cancelled: r.cancelled ?? false,
    stopping: r.trainStopping ?? false,
    commercialStop: r.commercialStop ?? null,
  }
}

export function toPosition(l: DtTrainLocation, now: number): Position {
  const [longitude, latitude] = l.location.coordinates
  return {
    latitude,
    longitude,
    speedKmh: l.speed ?? null,
    observedAt: l.timestamp,
    stale: isStale(l.timestamp, now),
  }
}

export function toTrain(t: DtTrain, names: StationNames, position: Position | null): Train {
  const { originScheduledAt: _internal, ...summary } = summarizeTrain(t, names)
  void _internal
  return {
    ...summary,
    position,
    // Only rows where the train stops are a timetable; pass-through points are noise for humans and agents.
    timetable: t.timeTableRows.filter((r) => r.trainStopping).map((r) => toTimetableEvent(r, names)),
    routeStations: t.timeTableRows.map((r) => r.stationShortCode).filter((code, i, all) => i === 0 || code !== all[i - 1]),
  }
}

export function toVehicle(
  l: DtTrainLocation,
  summary: TrainSummary | null,
  fetchedAt: string,
  now: number,
): Vehicle {
  const p = toPosition(l, now)
  return {
    id: trainId(l.departureDate, l.trainNumber),
    provider: PROVIDER_ID,
    mode: 'train',
    vehicleNumber: String(l.trainNumber),
    departureDate: l.departureDate,
    trainType: summary?.trainType ?? null,
    trainCategory: summary?.trainCategory ?? null,
    commuterLine: summary?.commuterLine ?? null,
    operator: summary?.operator ?? null,
    latitude: p.latitude,
    longitude: p.longitude,
    speedKmh: p.speedKmh,
    origin: summary?.origin ?? null,
    destination: summary?.destination ?? null,
    nextStation: summary?.nextStation ?? null,
    delaySeconds: summary?.delaySeconds ?? null,
    // Without a schedule match nothing is known about punctuality.
    status: summary?.status ?? 'unknown',
    observedAt: p.observedAt,
    fetchedAt,
    stale: p.stale,
  }
}

const STATION_KIND = {
  STATION: 'station',
  STOPPING_POINT: 'stopping_point',
  TURNOUT_IN_THE_OPEN_LINE: 'turnout',
} as const

export function toStation(s: DtStation): Station {
  return {
    code: s.stationShortCode,
    // Digitraffic suffixes some names with " asema"; keep the provider's name verbatim.
    name: s.stationName,
    uicCode: s.stationUICCode ?? null,
    countryCode: s.countryCode ?? null,
    latitude: s.latitude,
    longitude: s.longitude,
    kind: STATION_KIND[s.type],
    passengerTraffic: s.passengerTraffic ?? false,
  }
}

/**
 * Builds arrival/departure board entries for one station from the trains
 * Digitraffic returns for it. Only rows at that station where the train stops
 * and that have not happened yet are included.
 */
export function toBoardEntries(trains: DtTrain[], stationCode: string, names: StationNames) {
  const arrivals: BoardEntry[] = []
  const departures: BoardEntry[] = []
  for (const t of trains) {
    const rows = t.timeTableRows
    const origin = stationRef(rows[0]?.stationShortCode, names)
    const destination = stationRef(rows.at(-1)?.stationShortCode, names)
    for (const r of rows) {
      if (r.stationShortCode !== stationCode || !r.trainStopping || r.actualTime) continue
      const ev = toTimetableEvent(r, names)
      const entry: BoardEntry = {
        trainId: trainId(t.departureDate, t.trainNumber),
        trainNumber: t.trainNumber,
        departureDate: t.departureDate,
        trainType: t.trainType ?? null,
        commuterLine: t.commuterLineID || null,
        operator: t.operatorShortCode ?? null,
        origin,
        destination,
        scheduledAt: ev.scheduledAt,
        estimatedAt: ev.estimatedAt,
        actualAt: ev.actualAt,
        delaySeconds: ev.delaySeconds,
        track: ev.track,
        cancelled: ev.cancelled || (t.cancelled ?? false),
      }
      ;(ev.type === 'arrival' ? arrivals : departures).push(entry)
    }
  }
  const when = (e: BoardEntry) => Date.parse(e.estimatedAt ?? e.scheduledAt)
  arrivals.sort((a, b) => when(a) - when(b))
  departures.sort((a, b) => when(a) - when(b))
  return { arrivals, departures }
}
