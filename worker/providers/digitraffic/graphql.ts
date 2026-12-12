/**
 * Digitraffic GraphQL source for the live vehicle snapshot.
 *
 * The REST path needs /live-trains (every timetable row of ~500–700 trains,
 * 7–10 MB of JSON) to describe the ~100–350 trains that have a position. This
 * query asks for exactly those trains — positions with their linked train —
 * and only the four timetable slices a summary needs:
 *
 *   first     origin (earliest scheduled row)
 *   last      destination (latest scheduled row)
 *   reported  two most recent rows with an actual time (current delay). Two, because
 *             a pass-through point has ARRIVAL and DEPARTURE at the same scheduled
 *             time and the provider's ordering of that tie is unspecified
 *   upcoming  next commercial stopping rows without an actual time (next station; the
 *             same rule as nextStopRow, so freight trains' technical stops do not
 *             crowd the real next stop out of the window)
 *
 * The slices are merged back into an ordered `timeTableRows` array so the
 * adapter's summary logic (currentDelaySeconds, nextStopRow) runs unchanged.
 * Field names follow the GraphQL schema at /api/v2/graphql/graphql.
 */
import { z } from 'zod'
import type { DtTimeTableRow, DtTrain, DtTrainLocation, ParsedList } from './schemas'

export const GRAPHQL_PATH = '/api/v2/graphql/graphql'

/** Upcoming commercial stopping rows fetched per train; extra rows absorb stops whose actual time was never reported. */
const UPCOMING = 6

const ROW = 'type scheduledTime actualTime unknownDelay trainStopping commercialStop cancelled station { shortCode }'

/** `today` is the Finnish calendar date (YYYY-MM-DD), for the cancelled-today count. */
export const vehiclesQuery = (today: string) => `{
  latestTrainLocations {
    timestamp speed accuracy location
    train {
      trainNumber departureDate runningCurrently cancelled deleted commuterLineid
      trainType { name trainCategory { name } }
      operator { shortCode }
      first: timeTableRows(orderBy: { scheduledTime: ASCENDING }, take: 1) { ${ROW} }
      last: timeTableRows(orderBy: { scheduledTime: DESCENDING }, take: 1) { ${ROW} }
      reported: timeTableRows(where: { actualTime: { unequals: null } }, orderBy: { scheduledTime: DESCENDING }, take: 2) { ${ROW} }
      upcoming: timeTableRows(where: { trainStopping: { equals: true }, actualTime: { equals: null }, or: [{ commercialStop: { equals: true } }, { commercialStop: { equals: null } }] }, orderBy: { scheduledTime: ASCENDING }, take: ${UPCOMING}) { ${ROW} }
    }
  }
  running: currentlyRunningTrains { trainNumber }
  cancelledToday: trainsByDepartureDate(departureDate: "${today}", where: { cancelled: { equals: true } }) { trainNumber }
}`

const isoDateTime = z.iso.datetime({ offset: true })

const GqlRow = z.object({
  type: z.enum(['ARRIVAL', 'DEPARTURE']),
  scheduledTime: isoDateTime,
  actualTime: isoDateTime.nullish(),
  unknownDelay: z.boolean().nullish(),
  trainStopping: z.boolean().nullish(),
  commercialStop: z.boolean().nullish(),
  cancelled: z.boolean().nullish(),
  station: z.object({ shortCode: z.string().min(1) }),
})
type GqlRow = z.infer<typeof GqlRow>

const GqlTrain = z.object({
  trainNumber: z.number().int(),
  departureDate: z.iso.date(),
  runningCurrently: z.boolean().nullish(),
  cancelled: z.boolean().nullish(),
  deleted: z.boolean().nullish(),
  commuterLineid: z.string().nullish(),
  trainType: z.object({ name: z.string(), trainCategory: z.object({ name: z.string() }).nullish() }).nullish(),
  operator: z.object({ shortCode: z.string() }).nullish(),
  first: z.array(GqlRow),
  last: z.array(GqlRow),
  reported: z.array(GqlRow),
  upcoming: z.array(GqlRow),
})

const GqlLocation = z.object({
  timestamp: isoDateTime,
  speed: z.number().nullish(),
  accuracy: z.number().nullish(),
  // [longitude, latitude], same order as the REST GeoJSON point.
  location: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
  // A position the provider cannot link to a train carries no train number or date: it is dropped and counted.
  train: GqlTrain,
})

const Envelope = z.object({
  data: z
    .object({ latestTrainLocations: z.array(z.unknown()), running: z.array(z.unknown()).nullish(), cancelledToday: z.array(z.unknown()).nullish() })
    .nullish(),
  errors: z.array(z.object({ message: z.string() })).nullish(),
})

export interface VehicleSnapshotSource {
  locations: ParsedList<DtTrainLocation>
  /** Trains with a position, timetable reduced to the rows a summary needs. */
  trains: DtTrain[]
  /** Count of currentlyRunningTrains (all running trains, with or without a position). */
  runningCount: number | null
  /** Trains departing today (Finnish date) that are cancelled. */
  cancelledTodayCount: number | null
}

const toRow = (r: GqlRow): DtTimeTableRow => ({
  stationShortCode: r.station.shortCode,
  type: r.type,
  trainStopping: r.trainStopping,
  commercialStop: r.commercialStop,
  cancelled: r.cancelled,
  scheduledTime: r.scheduledTime,
  actualTime: r.actualTime,
  unknownDelay: r.unknownDelay,
})

/** Merges the slices into one row list in timetable order, without duplicates. */
function mergeRows(t: z.infer<typeof GqlTrain>): DtTimeTableRow[] {
  const seen = new Map<string, GqlRow>()
  for (const r of [...t.first, ...t.reported, ...t.upcoming, ...t.last]) seen.set(`${r.scheduledTime}|${r.type}|${r.station.shortCode}`, r)
  const order = (r: GqlRow) => Date.parse(r.scheduledTime) * 2 + (r.type === 'DEPARTURE' ? 1 : 0)
  return [...seen.values()].sort((a, b) => order(a) - order(b)).map(toRow)
}

/**
 * Validates the GraphQL response record by record (a malformed record is
 * dropped and counted) and maps it to the REST provider shapes.
 * A GraphQL `errors` array or a missing `data` is a hard error.
 */
export function fromGraphQLVehicles(payload: unknown): VehicleSnapshotSource {
  const env = Envelope.parse(payload)
  if (env.errors?.length || !env.data) throw new TypeError(`Digitraffic GraphQL error: ${env.errors?.map((e) => e.message).join('; ') ?? 'no data'}`)
  const items: DtTrainLocation[] = []
  const trains: DtTrain[] = []
  let rejected = 0
  for (const record of env.data.latestTrainLocations) {
    const r = GqlLocation.safeParse(record)
    if (!r.success) {
      rejected++
      continue
    }
    const { train: t } = r.data
    items.push({
      trainNumber: t.trainNumber,
      departureDate: t.departureDate,
      timestamp: r.data.timestamp,
      location: { type: 'Point', coordinates: r.data.location },
      speed: r.data.speed,
      accuracy: r.data.accuracy,
    })
    if (t.deleted) continue
    trains.push({
      trainNumber: t.trainNumber,
      departureDate: t.departureDate,
      operatorShortCode: t.operator?.shortCode,
      trainType: t.trainType?.name,
      trainCategory: t.trainType?.trainCategory?.name,
      commuterLineID: t.commuterLineid,
      runningCurrently: t.runningCurrently,
      cancelled: t.cancelled,
      deleted: t.deleted,
      timeTableRows: mergeRows(t),
    })
  }
  return {
    locations: { items, rejected },
    trains,
    runningCount: env.data.running?.length ?? null,
    cancelledTodayCount: env.data.cancelledToday?.length ?? null,
  }
}
