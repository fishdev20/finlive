import { describe, expect, it } from 'vitest'
import { bearingDegrees, boundsOf, distanceMeters, headingFromPositions, isValidLonLat, nearest, simplifyLine, withinRadius, type LonLat } from '../../shared/geo'

const HKI: LonLat = [24.9414, 60.1719]
const PSL: LonLat = [24.9333, 60.1986]

describe('spatial utilities', () => {
  it('distance in metres', () => {
    expect(Math.round(distanceMeters(HKI, PSL))).toBeGreaterThan(2900)
    expect(Math.round(distanceMeters(HKI, PSL))).toBeLessThan(3100)
    expect(distanceMeters(HKI, HKI)).toBe(0)
  })

  it('bearing clockwise from north', () => {
    expect(Math.round(bearingDegrees([25, 60], [25, 61]))).toBe(0)
    expect(Math.round(bearingDegrees([25, 60], [26, 60]))).toBe(90)
    expect(Math.round(bearingDegrees([25, 61], [25, 60]))).toBe(180)
    expect(Math.round(bearingDegrees([26, 60], [25, 60]))).toBe(270)
  })

  it('heading needs two valid, time-ordered positions far enough apart', () => {
    expect(headingFromPositions({ position: [25, 60], at: 0 }, { position: [25, 60.001], at: 1000 })).toBe(0)
    expect(headingFromPositions({ position: [25, 60], at: 0 }, { position: [25, 60.00001], at: 1000 })).toBeNull() // ~1 m: jitter
    expect(headingFromPositions({ position: [25, 60], at: 1000 }, { position: [25, 61], at: 1000 })).toBeNull() // same time
    expect(headingFromPositions({ position: [250, 60], at: 0 }, { position: [25, 61], at: 1000 })).toBeNull() // invalid
  })

  it('validates coordinates', () => {
    expect(isValidLonLat(24.9, 60.1)).toBe(true)
    expect(isValidLonLat(250.011, 60.25)).toBe(false)
    expect(isValidLonLat(0, 0)).toBe(false)
    expect(isValidLonLat(Number.NaN, 60)).toBe(false)
    expect(isValidLonLat(null, 60)).toBe(false)
  })

  it('radius search is nearest-first with stable ties, and nearest() takes k', () => {
    const items = [
      { id: 'b', p: PSL as LonLat },
      { id: 'a', p: HKI as LonLat },
      { id: 'c', p: [24.9414, 60.1719] as LonLat },
      { id: 'none', p: null },
    ]
    const r = withinRadius(items, HKI, 1000, (x) => x.p, (x) => x.id)
    expect(r.map((x) => x.item.id)).toEqual(['a', 'c'])
    expect(r[0]!.distanceMeters).toBe(0)
    expect(nearest(items, HKI, 3, (x) => x.p, (x) => x.id).map((x) => x.item.id)).toEqual(['a', 'c', 'b'])
  })

  it('bounds and Douglas–Peucker simplification', () => {
    expect(boundsOf([])).toBeNull()
    expect(boundsOf([[1, 2], [3, -1]])).toEqual({ minLon: 1, minLat: -1, maxLon: 3, maxLat: 2 })
    const line: LonLat[] = [[25, 60], [25.0001, 60.00001], [25.0002, 60], [25.01, 60]]
    const s = simplifyLine(line, 5)
    expect(s[0]).toEqual(line[0])
    expect(s.at(-1)).toEqual(line.at(-1))
    expect(s.length).toBeLessThan(line.length)
    expect(simplifyLine(line, 0)).toEqual(line)
  })
})
