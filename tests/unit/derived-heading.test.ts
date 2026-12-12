import { describe, expect, it } from 'vitest'
import type { TransitVehicle } from '@shared/domain'
import { deriveHeadings } from '../../src/features/transport/derived-heading'

const v = (lon: number, lat: number, at: string, heading: number | null = null) =>
  ({ id: 'x', headingDegrees: heading, longitude: lon, latitude: lat, observedAt: at }) as TransitVehicle

describe('deriveHeadings', () => {
  it('needs two positions at least 15 m apart', () => {
    const a = deriveHeadings(new Map(), [v(24.9, 60.2, '2026-12-11T10:00:00Z')])
    expect(a.headings.size).toBe(0)
    // ~5 m north: too small to trust.
    const b = deriveHeadings(a.memory, [v(24.9, 60.20005, '2026-12-11T10:00:10Z')])
    expect(b.headings.size).toBe(0)
    // ~110 m north of the first position.
    const c = deriveHeadings(b.memory, [v(24.9, 60.201, '2026-12-11T10:00:20Z')])
    expect(c.headings.get('x')).toBe(0)
  })

  it('keeps the last derived heading while stopped, and is repeatable', () => {
    const a = deriveHeadings(new Map(), [v(24.9, 60.2, '2026-12-11T10:00:00Z')])
    const b = deriveHeadings(a.memory, [v(24.902, 60.2, '2026-12-11T10:00:10Z')]) // east
    expect(b.headings.get('x')).toBe(90)
    const c = deriveHeadings(b.memory, [v(24.902, 60.2, '2026-12-11T10:00:20Z')])
    expect(c.headings.get('x')).toBe(90)
    // Same input twice (React may render twice): same answer.
    expect(deriveHeadings(b.memory, [v(24.902, 60.2, '2026-12-11T10:00:20Z')]).headings.get('x')).toBe(90)
  })

  it('never overrides a provider heading or invents one without a position', () => {
    const a = deriveHeadings(new Map(), [v(24.9, 60.2, '2026-12-11T10:00:00Z', 45)])
    expect(a.memory.size).toBe(0)
    const none = deriveHeadings(new Map(), [{ ...v(0, 0, '2026-12-11T10:00:00Z'), latitude: null, longitude: null }])
    expect(none.memory.size).toBe(0)
  })
})
