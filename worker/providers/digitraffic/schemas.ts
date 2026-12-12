/**
 * Zod schemas for the Digitraffic railway payloads FinLive consumes.
 * Field names follow the provider exactly (see rata.digitraffic.fi/swagger)
 * and must never leak past the adapter. Unknown keys are stripped.
 */
import { z } from 'zod'

const isoDateTime = z.iso.datetime({ offset: true })
const isoDate = z.iso.date()

export const DtTrainLocation = z.object({
  trainNumber: z.number().int(),
  departureDate: isoDate,
  timestamp: isoDateTime,
  location: z.object({
    type: z.literal('Point'),
    // GeoJSON order: [longitude, latitude]
    coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
  }),
  speed: z.number().nullish(),
  accuracy: z.number().nullish(),
  isGpsLocation: z.boolean().nullish(),
})
export type DtTrainLocation = z.infer<typeof DtTrainLocation>

export const DtTimeTableRow = z.object({
  stationShortCode: z.string(),
  stationUICCode: z.number().int().nullish(),
  countryCode: z.string().nullish(),
  type: z.enum(['ARRIVAL', 'DEPARTURE']),
  trainStopping: z.boolean().nullish(),
  commercialStop: z.boolean().nullish(),
  commercialTrack: z.string().nullish(),
  cancelled: z.boolean().nullish(),
  scheduledTime: isoDateTime,
  liveEstimateTime: isoDateTime.nullish(),
  actualTime: isoDateTime.nullish(),
  differenceInMinutes: z.number().int().nullish(),
  unknownDelay: z.boolean().nullish(),
})
export type DtTimeTableRow = z.infer<typeof DtTimeTableRow>

export const DtTrain = z.object({
  trainNumber: z.number().int(),
  departureDate: isoDate,
  operatorShortCode: z.string().nullish(),
  trainType: z.string().nullish(),
  trainCategory: z.string().nullish(),
  commuterLineID: z.string().nullish(),
  runningCurrently: z.boolean().nullish(),
  cancelled: z.boolean().nullish(),
  deleted: z.boolean().nullish(),
  timeTableRows: z.array(DtTimeTableRow),
})
export type DtTrain = z.infer<typeof DtTrain>

export const DtStation = z.object({
  stationShortCode: z.string().min(1),
  stationName: z.string().min(1),
  stationUICCode: z.number().int().nullish(),
  countryCode: z.string().nullish(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  type: z.enum(['STATION', 'STOPPING_POINT', 'TURNOUT_IN_THE_OPEN_LINE']),
  passengerTraffic: z.boolean().nullish(),
})
export type DtStation = z.infer<typeof DtStation>

export interface ParsedList<T> {
  items: T[]
  rejected: number
}

/**
 * Validates a top-level array record by record. A malformed record is dropped
 * and counted instead of failing the whole payload; a payload that is not an
 * array at all is a hard error.
 */
export function parseList<T>(schema: z.ZodType<T>, payload: unknown): ParsedList<T> {
  if (!Array.isArray(payload)) {
    throw new TypeError(`Expected an array from Digitraffic, got ${payload === null ? 'null' : typeof payload}`)
  }
  const items: T[] = []
  let rejected = 0
  for (const record of payload) {
    const result = schema.safeParse(record)
    if (result.success) items.push(result.data)
    else rejected++
  }
  return { items, rejected }
}
