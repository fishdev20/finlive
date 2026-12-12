import { describe, expect, it } from 'vitest'
import { BBox, StationCode, TrainParams, TrainsQuery, inBBox, type Vehicle } from '@shared/domain'
import { filterVehicles } from '../../worker/services/railway-service'

const vehicle = (over: Partial<Vehicle>): Vehicle => ({
  id: 'digitraffic-rail:2026-12-11:1',
  provider: 'digitraffic-rail',
  mode: 'train',
  vehicleNumber: '1',
  departureDate: '2026-12-11',
  trainType: 'IC',
  trainCategory: 'Long-distance',
  commuterLine: null,
  operator: 'vr',
  latitude: 60.2,
  longitude: 24.9,
  speedKmh: 100,
  origin: { code: 'HKI', name: 'Helsinki asema' },
  destination: { code: 'TPE', name: 'Tampere asema' },
  nextStation: { code: 'PSL', name: 'Pasila asema' },
  delaySeconds: 0,
  status: 'on_time',
  observedAt: '2026-12-11T10:00:00.000Z',
  fetchedAt: '2026-12-11T10:00:01.000Z',
  stale: false,
  ...over,
})

describe('TrainsQuery', () => {
  it('applies defaults and coerces strings', () => {
    expect(TrainsQuery.parse({})).toEqual({ limit: 100, offset: 0 })
    expect(TrainsQuery.parse({ minSpeed: '50', trainType: 'ic, s', status: 'delayed,unknown', limit: '10' })).toMatchObject({
      minSpeed: 50,
      trainType: ['IC', 'S'],
      status: ['delayed', 'unknown'],
      limit: 10,
    })
  })

  it('rejects invalid values and unknown parameters', () => {
    expect(TrainsQuery.safeParse({ limit: '0' }).success).toBe(false)
    expect(TrainsQuery.safeParse({ limit: '501' }).success).toBe(false)
    expect(TrainsQuery.safeParse({ status: 'late' }).success).toBe(false)
    expect(TrainsQuery.safeParse({ minSpeed: '200', maxSpeed: '100' }).success).toBe(false)
    expect(TrainsQuery.safeParse({ nope: '1' }).success).toBe(false)
    expect(TrainsQuery.safeParse({ minSpeed: 'fast' }).success).toBe(false)
  })

  it('validates bounding boxes', () => {
    expect(BBox.parse('24,60,25,61')).toEqual({ minLon: 24, minLat: 60, maxLon: 25, maxLat: 61 })
    expect(BBox.safeParse('25,60,24,61').success).toBe(false)
    expect(BBox.safeParse('1,2,3').success).toBe(false)
    expect(BBox.safeParse('0,95,1,96').success).toBe(false)
  })

  it('validates train params and station codes', () => {
    expect(TrainParams.parse({ date: '2026-12-11', number: '9' })).toEqual({ date: '2026-12-11', number: 9 })
    expect(TrainParams.safeParse({ date: '11.12.2026', number: '9' }).success).toBe(false)
    expect(StationCode.parse('hki')).toBe('HKI')
    expect(StationCode.safeParse('../etc').success).toBe(false)
  })
})

describe('filterVehicles', () => {
  const vehicles = [
    vehicle({ id: 'a', vehicleNumber: '9', trainType: 'S', speedKmh: 180, delaySeconds: 600, status: 'delayed', latitude: 61.5, longitude: 23.8 }),
    vehicle({ id: 'b', vehicleNumber: '27', trainType: 'IC', speedKmh: 40, delaySeconds: 0 }),
    vehicle({ id: 'c', vehicleNumber: '8939', trainType: 'HL', commuterLine: 'I', speedKmh: null, delaySeconds: null, status: 'unknown' }),
  ]
  const q = (input: Record<string, string>) => TrainsQuery.parse(input)
  const ids = (input: Record<string, string>) => filterVehicles(vehicles, q(input)).map((v) => v.id)

  it('filters by type, status, speed and delay', () => {
    expect(ids({ trainType: 'ic,hl' })).toEqual(['b', 'c'])
    expect(ids({ status: 'unknown' })).toEqual(['c'])
    expect(ids({ minSpeed: '100' })).toEqual(['a'])
    // unknown speed is excluded by speed filters
    expect(ids({ maxSpeed: '200' })).toEqual(['a', 'b'])
    // unknown delay never matches a delay filter
    expect(ids({ minDelay: '0' })).toEqual(['a', 'b'])
    expect(ids({ minDelay: '5' })).toEqual(['a'])
  })

  it('filters by bounding box (lon/lat order)', () => {
    expect(ids({ bbox: '23,61,24,62' })).toEqual(['a'])
    expect(inBBox(24.9, 60.2, { minLon: 24, minLat: 60, maxLon: 25, maxLat: 61 })).toBe(true)
    expect(inBBox(60.2, 24.9, { minLon: 24, minLat: 60, maxLon: 25, maxLat: 61 })).toBe(false)
  })

  it('searches numbers, type+number, commuter line and stations', () => {
    expect(ids({ search: '27' })).toEqual(['b'])
    expect(ids({ search: 'S 9' })).toEqual(['a'])
    expect(ids({ search: 'i' })).toEqual(['c'])
    expect(ids({ search: 'tampere' })).toEqual(['a', 'b', 'c'])
    expect(ids({ search: 'nowhere' })).toEqual([])
  })
})
