/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FeedDecodeError, parseServiceAlerts, parseStopTimes, parseTripStops, parseTripSummaries, parseVehiclePositions } from '../../worker/providers/hsl/gtfs-rt'
import { decodeFeed, encodeFeed, hslFixture, hslMeta } from '../hsl-fixtures'

/** Reference: what the official bindings say each trip's first/last stop is. */
function referenceSummaries(bytes: Uint8Array) {
  return decodeFeed(bytes)
    .entity.filter((e) => e.tripUpdate)
    .map((e) => {
      const stus = (e.tripUpdate.stopTimeUpdate ?? []).filter((s: { stopId?: string }) => s.stopId)
      return {
        routeId: e.tripUpdate.trip.routeId,
        startTime: e.tripUpdate.trip.startTime,
        firstStopId: stus[0]?.stopId ?? null,
        lastStopId: stus.at(-1)?.stopId ?? null,
        stopTimeUpdates: (e.tripUpdate.stopTimeUpdate ?? []).length,
      }
    })
}

describe('HSL vehicle positions (gtfs-realtime-bindings)', () => {
  const parsed = parseVehiclePositions(hslFixture('vehicle-positions.pb'))

  it('decodes every entity with a vehicle id and rejects the one without', () => {
    expect(parsed.items).toHaveLength(hslMeta.vehicles - 1)
    expect(parsed.rejected).toBe(1)
    expect(parsed.header.incrementality).toBe('FULL_DATASET')
    expect(parsed.header.timestamp).toBeGreaterThan(0)
  })

  it('keeps provider units and absence: speed in m/s, missing position as null', () => {
    const noPos = parsed.items.find((v) => v.vehicleId === '22/999')!
    expect(noPos.latitude).toBeNull()
    expect(noPos.speed).toBeNull()
    expect(noPos.bearing).toBeNull()
    const dup = parsed.items.find((v) => v.vehicleId === '90/1099')!
    expect(dup.speed).toBeCloseTo(22.5)
    expect(dup.routeId).toBe('3001H')
    expect(dup.currentStatus).toBe('IN_TRANSIT_TO')
  })

  it('reads a zero bearing as present (the adapter decides what it means)', () => {
    expect(parsed.items.find((v) => v.vehicleId === '12/997')!.bearing).toBe(0)
  })

  it('throws a decode error on bytes that are not a feed', () => {
    expect(() => parseVehiclePositions(new TextEncoder().encode('<html>gateway timeout</html>'))).toThrow(FeedDecodeError)
  })

  it('rejects records that fail validation without failing the feed', () => {
    const feed = decodeFeed(hslFixture('vehicle-positions.pb'))
    feed.entity[0]!.vehicle.trip.startDate = '2026-12-11' // wrong format: GTFS uses YYYYMMDD
    const r = parseVehiclePositions(encodeFeed(feed))
    expect(r.items).toHaveLength(hslMeta.vehicles - 2)
    expect(r.rejected).toBe(2)
  })
})

describe('HSL trip updates (lean reader)', () => {
  const bytes = hslFixture('trip-updates.pb')

  it('matches the official bindings on every trip of the fixture', () => {
    const lean = parseTripSummaries(bytes)
    expect(lean.rejected).toBe(0)
    expect(lean.items.map((t) => ({ routeId: t.routeId, startTime: t.startTime, firstStopId: t.firstStopId, lastStopId: t.lastStopId, stopTimeUpdates: t.stopTimeUpdates }))).toEqual(
      referenceSummaries(bytes),
    )
    expect(lean.items).toHaveLength(hslMeta.trips)
  })

  it('extracts the entries of one stop, matching the bindings', () => {
    const stop = hslMeta.busyStop
    const lean = parseStopTimes(bytes, [stop])
    const ref = decodeFeed(bytes).entity.flatMap((e) =>
      (e.tripUpdate.stopTimeUpdate ?? []).filter((s: { stopId?: string }) => s.stopId === stop).map((s: { departure?: { time?: number }; arrival?: { time?: number } }) => [e.tripUpdate.trip.routeId, s.departure?.time ?? null, s.arrival?.time ?? null]),
    )
    expect(lean.items.map((s) => [s.trip.routeId, s.departureTime, s.arrivalTime])).toEqual(ref)
    expect(lean.items.length).toBeGreaterThan(5)
    expect(lean.items.every((s) => s.stopId === stop && s.departureDelay === null)).toBe(true)
  })

  it('throws a decode error on truncated bytes', () => {
    expect(() => parseTripSummaries(bytes.slice(0, Math.floor(bytes.length / 2)))).toThrow(FeedDecodeError)
  })

  const live = '.snapshots/hsl-trip-updates.pb'
  it.skipIf(!existsSync(live))('matches the bindings on a full live snapshot (pnpm snapshots)', () => {
    const big = new Uint8Array(readFileSync(live))
    const lean = parseTripSummaries(big)
    expect(lean.items.map((t) => ({ routeId: t.routeId, startTime: t.startTime, firstStopId: t.firstStopId, lastStopId: t.lastStopId, stopTimeUpdates: t.stopTimeUpdates }))).toEqual(referenceSummaries(big))
  })
})

describe('HSL service alerts', () => {
  it('decodes alerts with translations, periods and informed entities', () => {
    const r = parseServiceAlerts(hslFixture('service-alerts.pb'))
    expect(r.items).toHaveLength(hslMeta.alerts)
    expect(r.rejected).toBe(0)
    const a = r.items.find((x) => x.id === 'synthetic-escape')!
    expect(a.routes).toEqual(['1001'])
    expect(a.header.map((h) => h.language)).toEqual(['en', 'fi'])
    expect(a.severity).toBe('WARNING')
    expect(a.effect).toBe('DETOUR')
  })
})

describe('HSL stops of one trip', () => {
  const bytes = hslFixture('trip-updates.pb')
  const entities = decodeFeed(bytes).entity.filter((e) => e.tripUpdate)

  it('matches the official bindings for every trip in the feed', () => {
    expect(entities.length).toBeGreaterThan(10)
    for (const { tripUpdate: u } of entities) {
      const { routeId, directionId, startDate, startTime } = u.trip
      const got = parseTripStops(bytes, { routeId, directionId: directionId ?? 0, startDate, startTime })
      expect(got.rejected).toBe(0)
      expect(got.items.map((s) => [s.stopId, s.arrivalTime, s.departureTime])).toEqual(
        u.stopTimeUpdate.map((s: { stopId: string; arrival?: { time?: number }; departure?: { time?: number } }) => [s.stopId, s.arrival?.time ? Number(s.arrival.time) : null, s.departure?.time ? Number(s.departure.time) : null]),
      )
    }
  })

  it('is empty for a trip the feed does not list', () => {
    expect(parseTripStops(bytes, { routeId: 'nope', directionId: 0, startDate: '20261211', startTime: '00:00:00' }).items).toEqual([])
  })
})
