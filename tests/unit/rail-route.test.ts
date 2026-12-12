import { describe, expect, it } from 'vitest'
import { buildRailGraph, pathLengthM, routeAlongTrack, type LonLat, type RailNetworkDoc } from '../../shared/rail-route'
import { fixture } from '../helpers'

const NETWORK = import.meta.glob<RailNetworkDoc>('../../public/data/rail-network.json', { eager: true, import: 'default' })
const network = Object.values(NETWORK)[0]!

/** Encode plain [lon, lat] polylines the way the build script does. */
const doc = (...lines: LonLat[][]): RailNetworkDoc => ({
  source: 'test',
  licence: 'test',
  lines: lines.map((l) => {
    const q = l.map(([lon, lat]) => [Math.round(lon * 1e5), Math.round(lat * 1e5)] as const)
    const enc = [q[0]![0], q[0]![1]]
    for (let i = 1; i < q.length; i++) enc.push(q[i]![0] - q[i - 1]![0], q[i]![1] - q[i - 1]![1])
    return enc
  }),
})

describe('routeAlongTrack (synthetic network)', () => {
  // Main line west→east along 60.00°N; a branch leaves at 25.00°E heading north.
  const main: LonLat[] = [[24.9, 60], [24.95, 60], [25, 60], [25.05, 60], [25.1, 60]]
  const branch: LonLat[] = [[25, 60], [25, 60.03], [25, 60.06]]
  const g = buildRailGraph(doc(main, branch))

  it('follows the track through a junction instead of cutting across', () => {
    const r = routeAlongTrack(g, [[24.9, 60.001], [25, 60.06]])
    expect(r.unmatchedLegs).toBe(0)
    expect(r.coordinates).toContainEqual([25, 60]) // passes the junction vertex
    expect(r.coordinates.at(-1)).toEqual([25, 60.06])
  })

  it('picks the line that keeps the whole route shortest, not the nearest vertex', () => {
    // The middle point sits between both lines; the destination is on the main line.
    const r = routeAlongTrack(g, [[24.9, 60], [25.003, 60.003], [25.1, 60]])
    expect(r.coordinates.some(([, lat]) => lat > 60.001)).toBe(false)
  })

  it('skips points far from any track and draws disconnected legs straight', () => {
    const island = buildRailGraph(doc(main, [[26, 61], [26.05, 61]]))
    const r = routeAlongTrack(island, [[24.9, 60], [25.1, 60], [20, 50], [26.05, 61]])
    expect(r.skippedPoints).toBe(1)
    expect(r.unmatchedLegs).toBe(1)
    expect(r.coordinates.at(-1)).toEqual([26.05, 61])
  })
})

describe('routeAlongTrack (Digitraffic network asset)', () => {
  const g = buildRailGraph(network)
  const stations = fixture<{ stationShortCode: string; longitude: number; latitude: number }[]>('stations.json')
  const byCode = new Map(stations.map((s) => [s.stationShortCode, [s.longitude, s.latitude] as LonLat]))
  const detail = fixture<{ timeTableRows: { stationShortCode: string }[] }[]>('train-detail.json')[0]!
  const codes = detail.timeTableRows.map((r) => r.stationShortCode).filter((c, i, all) => i === 0 || c !== all[i - 1])
  const points = codes.map((c) => byCode.get(c)!).filter(Boolean)

  it('routes the fixture train (Helsinki → Joensuu) entirely on track', () => {
    const r = routeAlongTrack(g, points)
    expect(r.unmatchedLegs).toBe(0)
    expect(r.skippedPoints).toBe(0)
    // Helsinki–Lahti–Kouvola–Luumäki–Lappeenranta–Imatra–Parikkala–Joensuu: about 475 km of track.
    const km = pathLengthM(r.coordinates) / 1000
    expect(km).toBeGreaterThan(455)
    expect(km).toBeLessThan(500)
    // Following curves is longer than joining the points straight, but not by much.
    expect(pathLengthM(r.coordinates)).toBeGreaterThanOrEqual(pathLengthM(points))
    expect(pathLengthM(r.coordinates) / pathLengthM(points)).toBeLessThan(1.15)
  })

  it('Pasila → Käpylä bends with the main line rather than cutting straight', () => {
    const psl = byCode.get('PSL')!
    const kap = byCode.get('KÄP')!
    const r = routeAlongTrack(g, [psl, byCode.get('LOP')!, kap])
    expect(r.unmatchedLegs).toBe(0)
    const ratio = pathLengthM(r.coordinates) / pathLengthM([psl, kap])
    expect(ratio).toBeGreaterThan(1.01)
    expect(ratio).toBeLessThan(1.5)
  })
})
