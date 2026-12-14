import { describe, expect, it } from 'vitest'
import type { TimetableEvent } from '@shared/domain'
import type { RawTripStop } from '../../worker/providers/hsl/gtfs-rt'
import { hslTripStops, railTripStops } from '../../worker/services/trip-stops'

const raw = (stopId: string, time: number | null, over: Partial<RawTripStop> = {}): RawTripStop => ({ stopId, arrivalTime: time, departureTime: time, arrivalDelay: null, departureDelay: null, scheduleRelationship: 'SCHEDULED', ...over })
const states = (xs: { state: unknown }[]) => xs.map((x) => x.state)

describe('stops of an HSL trip', () => {
  it('places the vehicle by its next stop and leaves schedule and delay unknown', () => {
    const r = hslTripStops([raw('A', 100), raw('B', 200), raw('C', 300)], 'hsl:B', 150)
    expect(states(r)).toEqual(['passed', 'next', 'ahead'])
    expect(r.every((s) => s.scheduledAt === null && s.delaySeconds === null)).toBe(true)
    expect(r[1]!.estimatedAt).toBe(new Date(200_000).toISOString())
  })

  it('says nothing about progress when the next stop is unknown or not on the trip', () => {
    expect(states(hslTripStops([raw('A', 100), raw('B', 200)], null, 150))).toEqual([null, null])
    expect(states(hslTripStops([raw('A', 100), raw('B', 200)], 'hsl:Z', 150))).toEqual([null, null])
  })

  it('uses the coming visit when a loop calls at the same stop twice', () => {
    const loop = [raw('A', 1000), raw('B', 2000), raw('A', 3000)]
    expect(states(hslTripStops(loop, 'hsl:A', 2500))).toEqual(['passed', 'passed', 'next'])
    expect(states(hslTripStops(loop, 'hsl:A', 900))).toEqual(['next', 'ahead', 'ahead'])
  })

  it('marks skipped stops', () => {
    expect(hslTripStops([raw('A', null, { scheduleRelationship: 'SKIPPED' })], null, 0)[0]).toMatchObject({ cancelled: true, estimatedAt: null })
  })
})

describe('stops of a train', () => {
  const ev = (code: string, type: 'arrival' | 'departure', over: Partial<TimetableEvent> = {}): TimetableEvent => ({
    station: { code, name: code }, type, scheduledAt: '2026-12-11T10:00:00.000Z', actualAt: null, estimatedAt: null, delaySeconds: null, track: null, cancelled: false, stopping: true, commercialStop: true, ...over,
  })
  const actual = { actualAt: '2026-12-11T10:01:00.000Z', delaySeconds: 60 }

  it('merges arrival and departure, and keeps the actual time', () => {
    const r = railTripStops([ev('A', 'departure', actual), ev('B', 'arrival'), ev('B', 'departure'), ev('C', 'arrival')])
    expect(r.map((s) => s.stop.code)).toEqual(['A', 'B', 'C'])
    expect(states(r)).toEqual(['passed', 'next', 'ahead'])
    expect(r[0]).toMatchObject({ estimatedAt: actual.actualAt, delaySeconds: 60, scheduledAt: '2026-12-11T10:00:00.000Z' })
  })

  it('a train standing at a station has that station as its next departure', () => {
    expect(states(railTripStops([ev('A', 'departure', actual), ev('B', 'arrival', actual), ev('B', 'departure'), ev('C', 'arrival')]))).toEqual(['passed', 'next', 'ahead'])
  })

  it('skips cancelled stops, and a finished trip is all passed', () => {
    expect(states(railTripStops([ev('A', 'departure', actual), ev('B', 'departure', { cancelled: true }), ev('C', 'arrival')]))).toEqual(['passed', 'passed', 'next'])
    expect(states(railTripStops([ev('A', 'departure', actual), ev('B', 'arrival', actual)]))).toEqual(['passed', 'passed'])
  })
})
