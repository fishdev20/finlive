import { describe, expect, it } from 'vitest'
import { gtfsInstant, gtfsTimeSeconds, helsinkiOffsetMinutes, isoServiceDate, serviceDayStart } from '../../shared/gtfs-time'

describe('GTFS service-day time (Europe/Helsinki)', () => {
  it('service day starts at local midnight on ordinary days', () => {
    expect(new Date(serviceDayStart('20261212')!).toISOString()).toBe('2026-12-11T22:00:00.000Z') // UTC+2
    expect(new Date(serviceDayStart('2026-07-01')!).toISOString()).toBe('2026-06-30T21:00:00.000Z') // UTC+3
  })

  it('counts from noon minus 12 h on DST change days', () => {
    // 2026-03-29: clocks go 03:00 → 04:00. Noon is UTC+3, so the day "starts" at 21:00Z, i.e. 23:00 local the day before.
    expect(new Date(serviceDayStart('20260329')!).toISOString()).toBe('2026-03-28T21:00:00.000Z')
    // 08:00:00 on that day is 08:00 local (UTC+3) = 05:00Z.
    expect(new Date(gtfsInstant('20260329', '08:00:00')!).toISOString()).toBe('2026-03-29T05:00:00.000Z')
    // 2026-10-25: clocks go 04:00 → 03:00; noon is UTC+2.
    expect(new Date(gtfsInstant('20261025', '12:00:00')!).toISOString()).toBe('2026-10-25T10:00:00.000Z')
  })

  it('handles times past midnight on the previous service day', () => {
    expect(new Date(gtfsInstant('20261211', '25:03:00')!).toISOString()).toBe('2026-12-11T23:03:00.000Z') // 01:03 local on 12-12
  })

  it('rejects malformed input', () => {
    expect(gtfsTimeSeconds('7:60:00')).toBeNull()
    expect(gtfsTimeSeconds('abc')).toBeNull()
    expect(serviceDayStart('2026-13')).toBeNull()
    expect(gtfsInstant('20261211', 'x')).toBeNull()
    expect(isoServiceDate('20261211')).toBe('2026-12-11')
  })

  it('reports the Helsinki offset', () => {
    expect(helsinkiOffsetMinutes(Date.parse('2026-12-11T12:00:00Z'))).toBe(120)
    expect(helsinkiOffsetMinutes(Date.parse('2026-07-11T12:00:00Z'))).toBe(180)
  })
})
