/**
 * Source registry: snapshot keys, cache policies and freshness bookkeeping.
 */
import type { DataSourceStatus, Freshness } from '@shared/domain'
import type { Snapshot, SnapshotPolicy } from '../cache/cache'

export const SOURCES = {
  vehicles: {
    id: 'rail.vehicles',
    name: 'Live vehicles (GraphQL)',
    endpoint: 'POST /api/v2/graphql/graphql · latestTrainLocations',
    policy: { ttlSeconds: 10, staleSeconds: 120 },
  },
  trainLocation: { id: 'rail.train-location', name: 'Train position', endpoint: '/train-locations/latest/{number}', policy: { ttlSeconds: 10, staleSeconds: 120 } },
  locations: { id: 'rail.locations', name: 'Train locations (REST fallback)', endpoint: '/train-locations/latest', policy: { ttlSeconds: 10, staleSeconds: 120 } },
  schedules: { id: 'rail.schedules', name: 'Live train schedules (REST fallback)', endpoint: '/live-trains', policy: { ttlSeconds: 30, staleSeconds: 300 } },
  stations: { id: 'rail.stations', name: 'Station metadata', endpoint: '/metadata/stations', policy: { ttlSeconds: 86_400, staleSeconds: 7 * 86_400 } },
  stationBoard: { id: 'rail.station-board', name: 'Station departures', endpoint: '/live-trains/station/{code}', policy: { ttlSeconds: 30, staleSeconds: 120 } },
  train: { id: 'rail.train', name: 'Individual train', endpoint: '/trains/{date}/{number}', policy: { ttlSeconds: 30, staleSeconds: 300 } },
  // HSL GTFS Realtime (https://realtime.hsl.fi). TTLs are FinLive's starting values, not provider requirements:
  // the feeds themselves send Cache-Control max-age 1 s (positions) and 5 s (trip updates, alerts).
  hslVehicles: { id: 'hsl.vehicle-positions', name: 'HSL vehicle positions', endpoint: 'GET /realtime/vehicle-positions/v2/hsl', policy: { ttlSeconds: 10, staleSeconds: 60 } },
  hslTripUpdates: { id: 'hsl.trip-updates', name: 'HSL trip updates', endpoint: 'GET /realtime/trip-updates/v2/hsl', policy: { ttlSeconds: 20, staleSeconds: 120 } },
  hslAlerts: { id: 'hsl.service-alerts', name: 'HSL service alerts', endpoint: 'GET /realtime/service-alerts/v2/hsl', policy: { ttlSeconds: 60, staleSeconds: 600 } },
  hslStopTimes: { id: 'hsl.stop-times', name: 'HSL stop predictions (trip updates)', endpoint: 'GET /realtime/trip-updates/v2/hsl · one stop', policy: { ttlSeconds: 20, staleSeconds: 60 } },
  hslTripStops: { id: 'hsl.trip-stops', name: 'HSL stops of one trip (trip updates)', endpoint: 'GET /realtime/trip-updates/v2/hsl · one trip', policy: { ttlSeconds: 20, staleSeconds: 60 } },
  hslStatic: { id: 'hsl.static', name: 'HSL static GTFS (routes, stops, shapes)', endpoint: 'hsl.zip, prebuilt (scripts/build-hsl-static.mjs)', policy: { ttlSeconds: 86_400, staleSeconds: 0 } },
  digitransitDepartures: { id: 'digitransit.departures', name: 'Digitransit stop departures', endpoint: 'POST /routing/v2/hsl/gtfs/v1 · stop.stoptimesWithoutPatterns', policy: { ttlSeconds: 30, staleSeconds: 120 } },
} as const satisfies Record<string, { id: string; name: string; endpoint: string; policy: SnapshotPolicy }>

export type SourceKey = keyof typeof SOURCES

/** A snapshot attempt: either data (possibly stale) or the error that prevented it. */
export type SourceOutcome<T> = { id: string; snapshot: Snapshot<T> } | { id: string; snapshot: null; error: string }

export function outcomeState(o: SourceOutcome<unknown>): DataSourceStatus['state'] {
  if (!o.snapshot) return 'error'
  return o.snapshot.stale ? 'stale' : 'ok'
}

/**
 * Freshness of a document. The first outcome is the document's primary source:
 * its fetch time and age are reported (secondary sources such as 24 h station
 * metadata would otherwise dominate). `stale` is true if any source is stale.
 */
export function buildFreshness(outcomes: SourceOutcome<unknown>[], observedAt: string | null): Freshness {
  const primary = outcomes[0]?.snapshot ?? null
  return {
    fetchedAt: primary?.fetchedAt ?? null,
    observedAt,
    ageSeconds: primary?.ageSeconds ?? null,
    stale: outcomes.some((o) => o.snapshot?.stale),
    sources: outcomes.map((o) => ({
      id: o.id,
      state: outcomeState(o),
      fetchedAt: o.snapshot?.fetchedAt ?? null,
      error: o.snapshot ? o.snapshot.error : o.error,
    })),
  }
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e))
