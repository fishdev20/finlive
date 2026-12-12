import { describe, expect, it } from 'vitest'
import { DELAY_THRESHOLD_SECONDS } from '@shared/domain'
import {
  classify,
  currentDelaySeconds,
  isStale,
  nextStopRow,
  summarizeTrain,
  toBoardEntries,
  toTimetableEvent,
  toVehicle,
  trainId,
} from '../../worker/providers/digitraffic/adapter'
import { DtStation, DtTrain, DtTrainLocation, parseList, type DtTimeTableRow } from '../../worker/providers/digitraffic/schemas'
import { NOW, fixture, meta } from '../helpers'

const names = (code: string) => ({ HKI: 'Helsinki asema', TPE: 'Tampere asema' })[code] ?? null

const row = (over: Partial<DtTimeTableRow>): DtTimeTableRow => ({
  stationShortCode: 'HKI',
  type: 'DEPARTURE',
  trainStopping: true,
  commercialStop: true,
  cancelled: false,
  scheduledTime: '2026-12-11T10:00:00.000Z',
  ...over,
})

describe('provider schema validation', () => {
  it('accepts the recorded fixtures and drops malformed records instead of failing', () => {
    const locations = parseList(DtTrainLocation, fixture('train-locations.json'))
    expect(locations.rejected).toBe(1)
    expect(locations.items.length).toBeGreaterThan(10)

    const trains = parseList(DtTrain, fixture('live-trains.json'))
    expect(trains.rejected).toBe(1)

    const stations = parseList(DtStation, fixture('stations.json'))
    expect(stations.rejected).toBe(0)
    expect(stations.items.find((s) => s.stationShortCode === 'HKI')?.stationName).toMatch(/Helsinki/)
  })

  it('rejects a non-array payload', () => {
    expect(() => parseList(DtTrain, { error: 'x' })).toThrow(TypeError)
  })

  it('rejects out-of-range coordinates', () => {
    const bad = { trainNumber: 1, departureDate: '2026-12-11', timestamp: '2026-12-11T10:00:00.000Z', location: { type: 'Point', coordinates: [200, 61] } }
    expect(DtTrainLocation.safeParse(bad).success).toBe(false)
  })
})

describe('normalization', () => {
  it('builds a provider-prefixed identity from departure date + train number', () => {
    expect(trainId('2026-12-11', 9)).toBe('digitraffic-rail:2026-12-11:9')
  })

  it('reads GeoJSON coordinates as [longitude, latitude]', () => {
    const l = DtTrainLocation.parse({
      trainNumber: 9,
      departureDate: '2026-12-11',
      timestamp: new Date(NOW).toISOString(),
      location: { type: 'Point', coordinates: [29.8, 61.9] },
      speed: 140,
    })
    const v = toVehicle(l, null, new Date(NOW).toISOString(), NOW)
    expect(v.longitude).toBe(29.8)
    expect(v.latitude).toBe(61.9)
    expect(v.id).toBe('digitraffic-rail:2026-12-11:9')
    expect(v.vehicleNumber).toBe('9')
  })

  it('computes delay from the last row with an actual time, in seconds', () => {
    const rows = [
      row({ scheduledTime: '2026-12-11T10:00:00.000Z', actualTime: '2026-12-11T10:01:00.000Z' }),
      row({ type: 'ARRIVAL', stationShortCode: 'TPE', scheduledTime: '2026-12-11T11:00:00.000Z', actualTime: '2026-12-11T11:04:30.000Z' }),
      row({ stationShortCode: 'TPE', scheduledTime: '2026-12-11T11:02:00.000Z', liveEstimateTime: '2026-12-11T11:06:00.000Z' }),
    ]
    expect(currentDelaySeconds(rows)).toBe(270)
    expect(nextStopRow(rows)?.scheduledTime).toBe('2026-12-11T11:02:00.000Z')
  })

  it('never treats missing delay information as on time', () => {
    expect(currentDelaySeconds([row({}), row({ type: 'ARRIVAL' })])).toBeNull()
    expect(currentDelaySeconds([row({ actualTime: '2026-12-11T10:05:00.000Z', unknownDelay: true })])).toBeNull()
    expect(classify(false, null)).toBe('unknown')
    expect(classify(false, DELAY_THRESHOLD_SECONDS - 1)).toBe('on_time')
    expect(classify(false, DELAY_THRESHOLD_SECONDS)).toBe('delayed')
    expect(classify(false, -300)).toBe('on_time')
    expect(classify(true, 0)).toBe('cancelled')
  })

  it('skips non-stopping and cancelled rows when finding the next stop', () => {
    const rows = [
      row({ actualTime: '2026-12-11T10:00:00.000Z' }),
      row({ stationShortCode: 'PASS', trainStopping: false }),
      row({ stationShortCode: 'CANC', cancelled: true }),
      row({ stationShortCode: 'TPE', type: 'ARRIVAL' }),
    ]
    expect(nextStopRow(rows)?.stationShortCode).toBe('TPE')
  })

  it('summarizes a train: origin, destination, names, status', () => {
    const t = DtTrain.parse({
      trainNumber: 1,
      departureDate: '2026-12-11',
      trainType: 'IC',
      operatorShortCode: 'vr',
      commuterLineID: '',
      timeTableRows: [row({ actualTime: '2026-12-11T10:05:00.000Z' }), row({ stationShortCode: 'TPE', type: 'ARRIVAL', scheduledTime: '2026-12-11T11:30:00.000Z' })],
    })
    const s = summarizeTrain(t, names)
    expect(s.origin).toEqual({ code: 'HKI', name: 'Helsinki asema' })
    expect(s.destination).toEqual({ code: 'TPE', name: 'Tampere asema' })
    expect(s.nextStation?.code).toBe('TPE')
    expect(s.delaySeconds).toBe(300)
    expect(s.status).toBe('delayed')
    expect(s.commuterLine).toBeNull()
  })

  it('timetable events use actual, else estimate, for delay', () => {
    expect(toTimetableEvent(row({ liveEstimateTime: '2026-12-11T10:02:00.000Z' }), names).delaySeconds).toBe(120)
    expect(toTimetableEvent(row({}), names).delaySeconds).toBeNull()
  })

  it('a vehicle without a schedule match has unknown status, not on time', () => {
    const l = parseList(DtTrainLocation, fixture('train-locations.json')).items.find((x) => x.trainNumber === meta.orphan)!
    const v = toVehicle(l, null, new Date(NOW).toISOString(), NOW)
    expect(v.status).toBe('unknown')
    expect(v.delaySeconds).toBeNull()
    expect(v.trainType).toBeNull()
  })

  it('detects stale observations', () => {
    expect(isStale(new Date(NOW - 121_000).toISOString(), NOW)).toBe(true)
    expect(isStale(new Date(NOW - 60_000).toISOString(), NOW)).toBe(false)
  })

  it('builds station boards from upcoming stopping rows only, sorted by time', () => {
    const trains = parseList(DtTrain, fixture('station-HKI.json')).items
    const { arrivals, departures } = toBoardEntries(trains, 'HKI', names)
    expect(departures.length).toBeGreaterThan(0)
    expect(arrivals.length).toBeGreaterThan(0)
    for (const list of [arrivals, departures]) {
      expect(list.every((e) => e.actualAt === null)).toBe(true)
      const times = list.map((e) => Date.parse(e.estimatedAt ?? e.scheduledAt))
      expect(times).toEqual([...times].sort((a, b) => a - b))
    }
  })
})
