/**
 * Digitransit (HSL routing API, OTP2 GraphQL) stop departures: the only
 * Digitransit query FinLive needs, because it is the only source of
 * scheduled-vs-realtime times and delays at a stop. Routes, stops, shapes and
 * modes come from the static HSL GTFS index instead (no per-request calls).
 *
 * Field names follow the published Digitransit schema
 * (https://digitransit.fi/en/developers/apis/1-routing-api/). Not verified
 * against the live API: no subscription key was available (the endpoint
 * answers 401 without one). Records that do not match are dropped and counted.
 */
import { z } from 'zod'
import type { Departure, TransportMode } from '@shared/domain'
import { isoFromSeconds, isoServiceDate } from '@shared/gtfs-time'
import type { GraphQLClient } from './client'

export const DIGITRANSIT_HSL_URL = 'https://api.digitransit.fi/routing/v2/hsl/gtfs/v1'

export const STOP_DEPARTURES_QUERY = /* GraphQL */ `
  query StopDepartures($id: String!, $n: Int!) {
    stop(id: $id) {
      gtfsId
      name
      stoptimesWithoutPatterns(numberOfDepartures: $n, omitNonPickups: true) {
        serviceDay
        scheduledDeparture
        realtimeDeparture
        departureDelay
        realtime
        realtimeState
        headsign
        trip {
          gtfsId
          directionId
          route { gtfsId shortName mode }
        }
      }
    }
  }
`

const Stoptime = z.object({
  serviceDay: z.number(),
  scheduledDeparture: z.number().int(),
  realtimeDeparture: z.number().int().nullable(),
  departureDelay: z.number().int().nullable(),
  realtime: z.boolean().nullable(),
  realtimeState: z.string().nullable(),
  headsign: z.string().nullable(),
  trip: z
    .object({
      gtfsId: z.string(),
      directionId: z.union([z.string(), z.number()]).nullable(),
      route: z.object({ gtfsId: z.string(), shortName: z.string().nullable(), mode: z.string().nullable() }),
    })
    .nullable(),
})

/** Validates the envelope; stop times are validated one by one so one bad record does not lose the board. */
export const StopDeparturesData = z.object({
  stop: z
    .object({
      gtfsId: z.string(),
      name: z.string(),
      stoptimesWithoutPatterns: z.array(z.unknown()).nullable(),
    })
    .nullable(),
})

const MODES: Record<string, TransportMode> = { BUS: 'bus', TRAM: 'tram', SUBWAY: 'metro', RAIL: 'train', FERRY: 'ferry' }

/** `HSL:1010107` → `hsl:1010107` */
const canonical = (gtfsId: string) => (gtfsId.startsWith('HSL:') ? `hsl:${gtfsId.slice(4)}` : `digitransit:${gtfsId}`)

export interface StopDeparturesResult {
  departures: Departure[]
  rejected: number
  partial: boolean
  errors: string[]
  found: boolean
}

export async function fetchStopDepartures(client: GraphQLClient, stopId: string, n: number, stop: { id: string; code: string | null; name: string | null }): Promise<StopDeparturesResult> {
  const r = await client.query(STOP_DEPARTURES_QUERY, { id: `HSL:${stopId}`, n }, StopDeparturesData)
  if (!r.data.stop) return { departures: [], rejected: 0, partial: r.partial, errors: r.errors, found: false }
  let rejected = 0
  const departures: Departure[] = []
  for (const item of r.data.stop.stoptimesWithoutPatterns ?? []) {
    const s = Stoptime.safeParse(item)
    if (!s.success) {
      rejected++
      continue
    }
    const t = s.data
    const scheduled = t.serviceDay + t.scheduledDeparture
    const realtime = t.realtime === true && t.realtimeDeparture !== null
    const estimated = realtime ? t.serviceDay + t.realtimeDeparture! : null
    const dayStart = isoFromSeconds(t.serviceDay)
    departures.push({
      type: 'departure',
      stop,
      routeId: t.trip ? canonical(t.trip.route.gtfsId) : null,
      routeName: t.trip?.route.shortName ?? null,
      mode: t.trip?.route.mode ? (MODES[t.trip.route.mode] ?? null) : null,
      headsign: t.headsign,
      trip: t.trip
        ? {
            id: t.trip.gtfsId,
            directionId: t.trip.directionId === null ? null : Number(t.trip.directionId),
            startDate: isoServiceDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Helsinki' }).format(new Date(Date.parse(dayStart) + 12 * 3600_000))),
            startTime: null,
            scheduleRelationship: t.realtimeState,
          }
        : null,
      scheduledAt: isoFromSeconds(scheduled),
      estimatedAt: estimated !== null ? isoFromSeconds(estimated) : null,
      // Delay only when a realtime estimate exists: a scheduled-only time says nothing about punctuality.
      delaySeconds: realtime ? (t.departureDelay ?? estimated! - scheduled) : null,
      realtime,
      cancelled: t.realtimeState === 'CANCELED',
      source: 'digitransit',
    })
  }
  return { departures, rejected, partial: r.partial, errors: r.errors, found: true }
}
