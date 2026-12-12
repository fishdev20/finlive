import { describe, expect, it } from 'vitest'
import { TrainsQuery } from '@shared/domain'
import { MemoryCacheStore } from '../../worker/cache/cache'
import { createServices } from '../../worker/services'
import { networkDocument, trainDocument, trainsDocument } from '../../worker/resources/documents'
import { cell, delay, renderMarkdown, table } from '../../worker/render/markdown'
import { recordCount, renderJson } from '../../worker/render/json'
import { BASE_URL, NOW, fixtureFetch, meta } from '../helpers'

const services = () =>
  createServices({ baseUrl: BASE_URL, user: 't' }, { fetch: fixtureFetch(), now: () => NOW, store: new MemoryCacheStore({ now: () => NOW }) })

describe('markdown primitives', () => {
  it('escapes table cells and renders empty tables explicitly', () => {
    expect(cell('a|b')).toBe('a\\|b')
    expect(cell(null)).toBe('—')
    expect(table(['A'], [])).toBe('_No records._')
    expect(table(['A', 'B'], [[1, 'x']])).toBe('| A | B |\n|---|---|\n| 1 | x |')
  })

  it('formats delays without hiding unknowns', () => {
    expect(delay(null)).toBe('unknown')
    expect(delay(20)).toBe('on time')
    expect(delay(420)).toBe('+7 min')
    expect(delay(-120)).toBe('-2 min')
  })
})

describe('trains representations', () => {
  it('Markdown contains title, source, freshness, summary, table, filters, pagination and links', async () => {
    const doc = await trainsDocument(services(), TrainsQuery.parse({ limit: '3' }), '/transport/trains?limit=3')
    const md = renderMarkdown(doc)
    expect(md).toMatch(/^# Live trains in Finland/)
    expect(md).toContain('Fintraffic / digitraffic.fi')
    expect(md).toMatch(/- Observed: 20\d\d-/)
    expect(md).toMatch(/- Fetched: 20\d\d-/)
    expect(md).toMatch(/- Freshness: fresh/)
    expect(md).toContain('## Summary')
    expect(md).toContain('| Train | Operator |')
    expect(md).toContain('## Filters')
    expect(md).toContain('Next page: `/transport/trains?limit=3&offset=3`')
    expect(md).toContain('## Related')
    expect(md).not.toMatch(/<[a-z]+[\s>]/i) // no HTML
  })

  it('JSON is the deterministic resource envelope', async () => {
    const s = services()
    const q = TrainsQuery.parse({ limit: '5' })
    const a = renderJson(await trainsDocument(s, q, '/transport/trains?limit=5'))
    const b = renderJson(await trainsDocument(s, q, '/transport/trains?limit=5'))
    expect(a).toBe(b)
    const doc = JSON.parse(a)
    expect(Object.keys(doc)).toEqual(['resource', 'schemaVersion', 'url', 'title', 'description', 'source', 'freshness', 'filters', 'summary', 'data', 'pagination', 'related'])
    expect(doc.resource).toBe('trains')
    expect(doc.schemaVersion).toBe('2.0')
    expect(doc.data).toHaveLength(5)
    expect(doc.pagination).toMatchObject({ limit: 5, offset: 0, nextOffset: 5 })
    expect(recordCount(doc)).toBe(5)
  })
})

describe('train and network representations', () => {
  it('renders a timetable', async () => {
    const doc = await trainDocument(services(), meta.detail.date, meta.detail.number)
    const md = renderMarkdown(doc)
    expect(md).toContain('## Timetable')
    expect(md).toContain('| Station | Event | Scheduled |')
    expect(md).toContain(`digitraffic-rail:${meta.detail.date}:${meta.detail.number}`)
    expect(recordCount(doc)).toBe(doc.data.timetable.length)
  })

  it('network markdown states the unknown-status rule', async () => {
    const md = renderMarkdown(await networkDocument(services()))
    expect(md).toContain('Unknown delay:')
    expect(md).toContain('never counted as on time')
    expect(md).toContain('## By train type')
  })
})
