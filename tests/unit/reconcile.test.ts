import { describe, expect, it } from 'vitest'
import type { TransitVehicle } from '@shared/domain'
import { reconcile, type HslCandidate, type RailCandidate } from '../../worker/services/reconcile'

const AT = Date.parse('2026-12-11T19:10:00Z') // 21:10 Helsinki
const OBS = '2026-12-11T19:26:35.000Z'

function v(over: Partial<TransitVehicle> & Pick<TransitVehicle, 'id' | 'provider'>): TransitVehicle {
  return {
    mode: 'train',
    providers: [{ provider: over.provider, id: over.id.split(':').slice(1).join(':'), observedAt: over.observedAt ?? OBS }],
    identity: 'single',
    identityNote: null,
    label: over.id,
    vehicleNumber: null,
    operator: null,
    routeId: null,
    routeName: null,
    trip: null,
    latitude: 60.2,
    longitude: 24.9,
    headingDegrees: null,
    speedKmh: 50,
    delaySeconds: null,
    status: 'unknown',
    origin: null,
    destination: null,
    nextStop: null,
    nextStopStatus: null,
    occupancy: null,
    observedAt: OBS,
    fetchedAt: OBS,
    stale: false,
    rail: null,
    ...over,
  }
}
const rail = (id: string, over: Partial<TransitVehicle> = {}, line: string | null = 'R', originAt: number | null = AT): RailCandidate => ({
  vehicle: v({ id: `digitraffic-rail:2026-12-11:${id}`, provider: 'digitraffic', delaySeconds: 240, status: 'delayed', label: `Train R ${id}`, ...over }),
  line,
  originAt,
})
const hsl = (id: string, over: Partial<TransitVehicle> = {}, line: string | null = 'R', startAt: number | null = AT): HslCandidate => ({
  vehicle: v({ id: `hsl:90/${id}`, provider: 'hsl', routeId: 'hsl:3001R', routeName: 'R', headingDegrees: 88, occupancy: 'few_seats_available', ...over }),
  line,
  startAt,
})

describe('commuter train reconciliation', () => {
  it('merges a unique schedule match into one vehicle with both provenances', () => {
    const r = reconcile([rail('9656')], [hsl('6315', { latitude: 60.2003 })])
    expect(r.merged).toBe(1)
    expect(r.vehicles).toHaveLength(1)
    const m = r.vehicles[0]!
    expect(m.id).toBe('digitraffic-rail:2026-12-11:9656')
    expect(m.identity).toBe('merged')
    expect(m.providers.map((p) => p.provider)).toEqual(['digitraffic', 'hsl'])
    expect(m.identityNote).toMatch(/line R and scheduled departure 21:10 on 2026-12-11.*33 m apart/)
  })

  it('applies field precedence: delay and status from Digitraffic, route and occupancy from HSL', () => {
    const m = reconcile([rail('9656')], [hsl('6315')]).vehicles[0]!
    expect(m.delaySeconds).toBe(240)
    expect(m.status).toBe('delayed')
    expect(m.routeId).toBe('hsl:3001R')
    expect(m.occupancy).toBe('few_seats_available')
  })

  it('takes position, speed and heading together from the newer observation', () => {
    const newerHsl = reconcile(
      [rail('1', { observedAt: '2026-12-11T19:26:00.000Z', speedKmh: 10, latitude: 60.2 })],
      [hsl('2', { observedAt: '2026-12-11T19:26:30.000Z', speedKmh: 70, latitude: 60.201, headingDegrees: 90 })],
    ).vehicles[0]!
    expect([newerHsl.speedKmh, newerHsl.headingDegrees, newerHsl.latitude]).toEqual([70, 90, 60.201])
    const newerRail = reconcile(
      [rail('1', { observedAt: '2026-12-11T19:26:40.000Z', speedKmh: 10 })],
      [hsl('2', { observedAt: '2026-12-11T19:26:30.000Z', speedKmh: 70, headingDegrees: 90 })],
    ).vehicles[0]!
    // Digitraffic has no heading: the newer Digitraffic position comes with heading null, not HSL's older one.
    expect([newerRail.speedKmh, newerRail.headingDegrees]).toEqual([10, null])
  })

  it('never links by proximity alone: same place, different scheduled departure stays separate', () => {
    const r = reconcile([rail('1')], [hsl('2', {}, 'R', AT + 60_000)])
    expect(r.merged).toBe(0)
    expect(r.vehicles.map((x) => x.identity)).toEqual(['single', 'single'])
  })

  it('never links by route name alone: same line, no schedule key', () => {
    const r = reconcile([rail('1', {}, 'R', null)], [hsl('2')])
    expect(r.merged).toBe(0)
    expect(r.vehicles).toHaveLength(2)
  })

  it('flags conflicting information: unique match but too far apart', () => {
    const r = reconcile([rail('1632', { latitude: 59.912, longitude: 23.273 }, 'H')], [hsl('1099', { latitude: 60.2, longitude: 24.9 }, 'H')])
    expect(r.merged).toBe(0)
    expect(r.conflict).toBe(2)
    expect(r.vehicles.map((x) => x.identity)).toEqual(['conflict', 'conflict'])
    expect(r.vehicles[0]!.identityNote).toMatch(/km apart; kept separate/)
  })

  it('tolerates more distance when the observations are further apart in time', () => {
    // 5 km apart, but observed 90 s apart: 3000 + 90 × 45 = 7050 m allowed.
    const r = reconcile([rail('1', { latitude: 60.2, observedAt: '2026-12-11T19:25:00.000Z' })], [hsl('2', { latitude: 60.245, observedAt: '2026-12-11T19:26:30.000Z' })])
    expect(r.merged).toBe(1)
  })

  it('marks ambiguous matches (coupled units with one trip) and keeps every record', () => {
    const r = reconcile([rail('9656')], [hsl('6315'), hsl('6316')])
    expect(r.merged).toBe(0)
    expect(r.ambiguous).toBe(3)
    expect(r.vehicles).toHaveLength(3)
    expect(r.vehicles.every((x) => x.identity === 'ambiguous')).toBe(true)
    expect(r.vehicles[0]!.identityNote).toMatch(/1 Digitraffic and 2 HSL candidates/)
  })

  it('merges without a distance check when one side has no position, and says so', () => {
    const r = reconcile([rail('1')], [hsl('2', { latitude: null, longitude: null })])
    expect(r.merged).toBe(1)
    expect(r.vehicles[0]!.latitude).toBe(60.2)
    expect(r.vehicles[0]!.identityNote).toMatch(/distance was not checked/)
  })

  it('leaves unrelated vehicles untouched and is deterministic', () => {
    const input: [RailCandidate[], HslCandidate[]] = [[rail('1', {}, null, null), rail('9656')], [hsl('6315'), hsl('bus', { mode: 'bus' }, null, null)]]
    const a = reconcile(...input)
    const b = reconcile(...input)
    expect(a).toEqual(b)
    expect(a.vehicles.map((x) => x.id)).toEqual(['digitraffic-rail:2026-12-11:1', 'digitraffic-rail:2026-12-11:9656', 'hsl:90/bus'])
  })
})
