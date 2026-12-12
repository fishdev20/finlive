import { describe, expect, it } from 'vitest'
import { headingOf, speedKmh, toDeparture, toServiceAlert, toTransitVehicle, tripKey } from '../../worker/providers/hsl/adapter'
import { parseServiceAlerts, parseStopTimes, parseTripSummaries, parseVehiclePositions } from '../../worker/providers/hsl/gtfs-rt'
import { HSL_STATIC, modeOfRouteType } from '../../worker/providers/hsl/static'
import { hslFixture, hslMeta } from '../hsl-fixtures'

const NOW = Date.parse(hslMeta.baseTime) + 5_000
const FETCHED = new Date(NOW).toISOString()
const vps = parseVehiclePositions(hslFixture('vehicle-positions.pb')).items
const trips = new Map(parseTripSummaries(hslFixture('trip-updates.pb')).items.map((t) => [tripKey(t)!, t]))
const vehicle = (id: string) => {
  const raw = vps.find((v) => v.vehicleId === id)!
  return toTransitVehicle(raw, trips.get(tripKey(raw) ?? '') ?? null, FETCHED, NOW)
}

describe('HSL normalization', () => {
  it('maps GTFS route types to modes as HSL uses them, unknown stays null', () => {
    expect([0, 900, 1, 109, 4, 3, 701, 702, 704].map(modeOfRouteType)).toEqual(['tram', 'tram', 'metro', 'train', 'ferry', 'bus', 'bus', 'bus', 'bus'])
    expect(modeOfRouteType(1700)).toBeNull()
    expect(modeOfRouteType(null)).toBeNull()
  })

  it('covers every mode in the fixture', () => {
    const modes = new Set(vps.map((v) => toTransitVehicle(v, null, FETCHED, NOW).mode))
    for (const m of ['bus', 'tram', 'metro', 'train', 'ferry', null]) expect(modes.has(m as never), String(m)).toBe(true)
  })

  it('converts m/s to km/h and never turns missing speed into 0', () => {
    expect(speedKmh(22.5)).toBe(81)
    expect(speedKmh(0)).toBe(0)
    expect(speedKmh(null)).toBeNull()
    expect(speedKmh(-1)).toBeNull()
    expect(speedKmh(Number.NaN)).toBeNull()
  })

  it('treats bearing 0 as unknown and out-of-range bearings as invalid', () => {
    expect(headingOf(0)).toBeNull()
    expect(headingOf(360)).toBeNull()
    expect(headingOf(92.4)).toBe(92)
    expect(headingOf(null)).toBeNull()
    const zero = vehicle('12/997')
    expect(zero.headingDegrees).toBeNull()
    expect(zero.speedKmh).toBe(0) // a real reading
  })

  it('drops an invalid position but keeps the vehicle', () => {
    const v = vehicle('90/2005')
    expect(v.latitude).toBeNull()
    expect(v.longitude).toBeNull()
    expect(v.headingDegrees).toBeNull()
    expect(v.mode).toBe('train')
  })

  it('a route missing from the static index gives mode null, never a guess', () => {
    const v = vehicle('18/998')
    expect(v.mode).toBeNull()
    expect(v.routeName).toBeNull()
    expect(v.label).toBe('Vehicle 18/998')
    expect(v.routeId).toBe('hsl:9999X')
  })

  it('has no delay (HSL realtime sends none) and so is never on time', () => {
    for (const raw of vps) {
      const v = toTransitVehicle(raw, null, FETCHED, NOW)
      expect(v.delaySeconds).toBeNull()
      expect(['unknown', 'cancelled']).toContain(v.status)
    }
  })

  it('keeps provider identity, provenance and both timestamps', () => {
    const v = vehicle('90/1099')
    expect(v.id).toBe('hsl:90/1099')
    expect(v.providers).toEqual([{ provider: 'hsl', id: '90/1099', observedAt: v.observedAt }])
    expect(v.operator).toBe('90')
    expect(v.vehicleNumber).toBe('1099')
    expect(v.observedAt).not.toBe(v.fetchedAt)
    expect(v.trip?.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(v.label).toBe('Train H')
  })

  it('joins trip updates for origin and destination, with stop names from the static index', () => {
    const joined = vps.map((raw) => toTransitVehicle(raw, trips.get(tripKey(raw) ?? '') ?? null, FETCHED, NOW)).filter((v) => v.destination)
    expect(joined.length).toBeGreaterThan(10)
    for (const v of joined) {
      expect(v.destination!.id).toMatch(/^hsl:/)
      expect(v.origin).not.toBeNull()
    }
    expect(joined.some((v) => v.destination!.name)).toBe(true)
  })

  it('marks observations older than two minutes as stale', () => {
    const raw = { ...vps[0]!, timestamp: Math.floor(NOW / 1000) - 600 }
    expect(toTransitVehicle(raw, null, FETCHED, NOW).stale).toBe(true)
    expect(toTransitVehicle({ ...raw, timestamp: null }, null, FETCHED, NOW).stale).toBe(true)
  })
})

describe('HSL alerts and departures', () => {
  const alerts = parseServiceAlerts(hslFixture('service-alerts.pb')).items.map((a) => toServiceAlert(a, NOW))

  it('computes activity from periods and maps modes from routes', () => {
    expect(alerts.find((a) => a.id === 'hsl:synthetic-expired')!.active).toBe(false)
    const esc = alerts.find((a) => a.id === 'hsl:synthetic-escape')!
    expect(esc.active).toBe(true)
    expect(esc.modes).toEqual(['tram'])
    expect(esc.severity).toBe('warning')
    expect(esc.language).toBe('en')
  })

  it('falls back to Finnish when the language is missing', () => {
    const fi = parseServiceAlerts(hslFixture('service-alerts.pb')).items.map((a) => toServiceAlert(a, NOW, 'de'))
    expect(fi.find((a) => a.id === 'hsl:synthetic-escape')!.language).toBe('fi')
  })

  it('trip-update departures have estimates but no scheduled time or delay', () => {
    const st = parseStopTimes(hslFixture('trip-updates.pb'), [hslMeta.busyStop]).items
    const deps = st.map((s) => toDeparture(s, 'departure')).filter((d) => d !== null)
    expect(deps.length).toBeGreaterThan(0)
    for (const d of deps) {
      expect(d.scheduledAt).toBeNull()
      expect(d.delaySeconds).toBeNull()
      expect(d.estimatedAt).not.toBeNull()
      expect(d.source).toBe('hsl-trip-updates')
      expect(d.stop.id).toBe(`hsl:${hslMeta.busyStop}`)
    }
    expect(HSL_STATIC.stop(`hsl:${hslMeta.busyStop}`)).not.toBeNull()
  })
})
