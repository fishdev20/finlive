import { inBBox, type Train, type TrainsQuery, type Vehicle } from '@shared/domain'
import type { SnapshotCache } from '../cache/cache'
import { summarizeTrain, toPosition, toTrain, toVehicle, trainId, type StationNames, type TrainSummary } from '../providers/digitraffic/adapter'
import type { DtTrainLocation } from '../providers/digitraffic/schemas'
import type { DigitrafficRail } from '../providers/digitraffic/rail'
import type { StationService } from './station-service'
import { SOURCES, errorMessage, type SourceOutcome } from './sources'

export interface LocationsSnapshot {
  items: DtTrainLocation[]
  rejected: number
}

export interface SchedulesSnapshot {
  trains: TrainSummary[]
  rejected: number
}

/** The GraphQL vehicle snapshot: positions with summaries already joined. */
export interface VehiclesSnapshot {
  locations: DtTrainLocation[]
  rejected: number
  trains: TrainSummary[]
  runningCount: number | null
  cancelledTodayCount: number | null
}

export interface VehiclesResult {
  vehicles: Vehicle[]
  /** Sources the list was built from, primary first (see buildFreshness). */
  outcomes: SourceOutcome<unknown>[]
  /** 'graphql': one reduced GraphQL request. 'rest': fallback to /train-locations/latest + /live-trains. */
  basis: 'graphql' | 'rest'
  /** False when the vehicles are served without schedule data (status unknown for all). */
  schedulesAvailable: boolean
  counts: { runningScheduled: number | null; cancelledScheduled: number | null }
  latestObservationAt: string | null
  /** Scheduled origin departure (ISO) per train id, for cross-provider identity. */
  originScheduledAt: Map<string, string>
}

const GRAPHQL_DOWN_KEY = 'rail.vehicles:down'
/** How long a GraphQL failure sends requests straight to the REST fallback. */
const GRAPHQL_RETRY_AFTER_SECONDS = 30

const byNumber = (a: Vehicle, b: Vehicle) => Number(a.vehicleNumber) - Number(b.vehicleNumber) || a.id.localeCompare(b.id)

/** Finnish calendar date (YYYY-MM-DD) of an instant. */
const finnishDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Helsinki', year: 'numeric', month: '2-digit', day: '2-digit' })
export const helsinkiDate = (ms: number) => finnishDate.format(new Date(ms))

export class RailwayService {
  private readonly rail: DigitrafficRail
  private readonly cache: SnapshotCache
  private readonly stations: StationService
  private readonly now: () => number

  constructor(rail: DigitrafficRail, cache: SnapshotCache, stations: StationService, now: () => number) {
    this.rail = rail
    this.cache = cache
    this.stations = stations
    this.now = now
  }

  /** REST fallback source: all current positions. */
  locations() {
    return this.cache.get(SOURCES.locations.id, SOURCES.locations.policy, () => this.rail.latestLocations())
  }

  /** REST fallback source: the ~7–10 MB /live-trains payload, reduced to summaries before caching. */
  async schedules(): Promise<SourceOutcome<SchedulesSnapshot>> {
    const { names } = await this.stations.names()
    try {
      const snapshot = await this.cache.get(SOURCES.schedules.id, SOURCES.schedules.policy, async () => {
        const { items, rejected } = await this.rail.liveTrains()
        return { trains: items.filter((t) => !t.deleted).map((t) => summarizeTrain(t, names)), rejected }
      })
      return { id: SOURCES.schedules.id, snapshot }
    } catch (e) {
      return { id: SOURCES.schedules.id, snapshot: null, error: errorMessage(e) }
    }
  }

  /** Primary source: positions joined with reduced schedules in one GraphQL request. */
  private graphqlVehicles(names: StationNames) {
    return this.cache.get<VehiclesSnapshot>(SOURCES.vehicles.id, SOURCES.vehicles.policy, async () => {
      const v = await this.rail.vehicles(helsinkiDate(this.now()))
      return {
        locations: v.locations.items,
        rejected: v.locations.rejected,
        trains: v.trains.map((t) => summarizeTrain(t, names)),
        runningCount: v.runningCount,
        cancelledTodayCount: v.cancelledTodayCount,
      }
    })
  }

  /**
   * Current vehicles. GraphQL first; if it fails with no usable cached
   * snapshot, the REST pair is used instead and the GraphQL failure is listed
   * among the sources.
   */
  async vehicles(): Promise<VehiclesResult> {
    const { names, outcome: stations } = await this.stations.names()
    const now = this.now()
    const build = (locations: DtTrainLocation[], trains: TrainSummary[], fetchedAt: string) => {
      const byId = new Map(trains.map((t) => [t.id, t]))
      return locations
        .map((l) => toVehicle(l, byId.get(trainId(l.departureDate, l.trainNumber)) ?? null, fetchedAt, now))
        .sort(byNumber)
    }
    const latest = (vehicles: Vehicle[]) => vehicles.reduce<string | null>((max, v) => (!max || v.observedAt > max ? v.observedAt : max), null)
    const origins = (trains: TrainSummary[]) => new Map(trains.filter((t) => t.originScheduledAt).map((t) => [t.id, t.originScheduledAt!]))

    // After a GraphQL failure, go straight to REST for a while instead of paying for retries on every request.
    let graphqlError = await this.cache.peek(GRAPHQL_DOWN_KEY)
    if (graphqlError === null) {
      try {
        const snap = await this.graphqlVehicles(names)
        const vehicles = build(snap.value.locations, snap.value.trains, snap.fetchedAt)
        return {
          vehicles,
          outcomes: [{ id: SOURCES.vehicles.id, snapshot: snap }, stations],
          basis: 'graphql',
          schedulesAvailable: true,
          counts: { runningScheduled: snap.value.runningCount, cancelledScheduled: snap.value.cancelledTodayCount },
          latestObservationAt: latest(vehicles),
          originScheduledAt: origins(snap.value.trains),
        }
      } catch (e) {
        graphqlError = errorMessage(e)
        await this.cache.mark(GRAPHQL_DOWN_KEY, graphqlError, GRAPHQL_RETRY_AFTER_SECONDS)
      }
    }

    // Positions are required; schedules are enrichment (vehicles are then served with unknown status).
    const [locations, schedules] = await Promise.all([this.locations(), this.schedules()])
    const trains = schedules.snapshot?.value.trains ?? null
    const vehicles = build(locations.value.items, trains ?? [], locations.fetchedAt)
    return {
      vehicles,
      outcomes: [{ id: SOURCES.locations.id, snapshot: locations }, schedules, stations, { id: SOURCES.vehicles.id, snapshot: null, error: graphqlError! }],
      basis: 'rest',
      schedulesAvailable: trains !== null,
      counts: {
        runningScheduled: trains ? trains.filter((t) => t.runningCurrently).length : null,
        // /live-trains is a rolling window, not the departure day: its cancelled count would not mean the
        // same as the GraphQL figure, so it is reported as unavailable rather than as a smaller number.
        cancelledScheduled: null,
      },
      latestObservationAt: latest(vehicles),
      originScheduledAt: origins(trains ?? []),
    }
  }

  /** One train: its own timetable and its own position, never the network-wide feeds. */
  async train(date: string, number: number) {
    const [{ names, outcome: stations }, location] = await Promise.all([
      this.stations.names(),
      this.cache.get(`${SOURCES.trainLocation.id}:${number}`, SOURCES.trainLocation.policy, () => this.rail.trainLocation(number)).then(
        (snapshot): SourceOutcome<LocationsSnapshot> => ({ id: SOURCES.trainLocation.id, snapshot }),
        (e): SourceOutcome<LocationsSnapshot> => ({ id: SOURCES.trainLocation.id, snapshot: null, error: errorMessage(e) }),
      ),
    ])
    const snapshot = await this.cache.get(`${SOURCES.train.id}:${date}:${number}`, SOURCES.train.policy, () => this.rail.train(date, number))
    // The position endpoint matches by number only; an overnight number can run under two departure dates.
    const l = location.snapshot?.value.items.find((x) => x.departureDate === date)
    const train: Train | null = snapshot.value ? toTrain(snapshot.value, names, l ? toPosition(l, this.now()) : null) : null
    return { train, outcomes: [{ id: SOURCES.train.id, snapshot } as SourceOutcome<unknown>, location, stations] }
  }
}

/** Applies TrainsQuery filters. Shared by the REST API, agent renderers and therefore the UI. */
export function filterVehicles(vehicles: Vehicle[], q: TrainsQuery): Vehicle[] {
  const types = q.trainType ? new Set(q.trainType) : null
  const statuses = q.status ? new Set(q.status) : null
  const needle = q.search?.toLocaleLowerCase('fi').replace(/\s+/g, ' ')
  const minDelaySeconds = q.minDelay === undefined ? undefined : q.minDelay * 60

  return vehicles.filter((v) => {
    if (types && (!v.trainType || !types.has(v.trainType.toUpperCase()))) return false
    if (q.operator && v.operator?.toLowerCase() !== q.operator) return false
    // Speed filters exclude vehicles whose speed is unknown.
    if (q.minSpeed !== undefined && (v.speedKmh === null || v.speedKmh < q.minSpeed)) return false
    if (q.maxSpeed !== undefined && (v.speedKmh === null || v.speedKmh > q.maxSpeed)) return false
    if (minDelaySeconds !== undefined && (v.delaySeconds === null || v.delaySeconds < minDelaySeconds)) return false
    if (statuses && !statuses.has(v.status)) return false
    if (q.bbox && !inBBox(v.longitude, v.latitude, q.bbox)) return false
    if (needle && !matchesSearch(v, needle)) return false
    return true
  })
}

function matchesSearch(v: Vehicle, needle: string) {
  const exact = [v.vehicleNumber, v.commuterLine, v.trainType && `${v.trainType} ${v.vehicleNumber}`, v.trainType && `${v.trainType}${v.vehicleNumber}`]
  if (exact.some((s) => s?.toLocaleLowerCase('fi') === needle)) return true
  // Station names match by substring only from 3 characters, so "P" finds line P, not every station with a p.
  return [v.origin, v.destination, v.nextStation].some(
    (s) => s && (s.code.toLocaleLowerCase('fi') === needle || (needle.length >= 3 && s.name?.toLocaleLowerCase('fi').includes(needle))),
  )
}
