import { describe, expect, it } from 'vitest'
import { appliedFilters, followUpRequests } from '../../src/features/agent/response'
import { testApp } from '../helpers'

describe('applied filters in the Agent Inspector', () => {
  it('reads the same filters from Markdown and JSON', async () => {
    const t = testApp()
    const path = '/transport?mode=tram,bus&limit=5'
    const md = appliedFilters('markdown', await (await t.request(path, 'text/markdown')).text())
    const json = appliedFilters('json', await (await t.request(path, 'application/json')).text())
    expect(md).toContainEqual(['mode', 'tram,bus'])
    expect(md).toContainEqual(['limit', '5'])
    expect(md).toEqual(json)
  })

  it('says when there are none, and when the body cannot tell', async () => {
    const t = testApp()
    expect(appliedFilters('markdown', await (await t.request('/network', 'text/markdown')).text())).toEqual([])
    expect(appliedFilters('html', '<!doctype html>')).toBeNull()
    expect(appliedFilters('json', 'not json')).toBeNull()
  })
})

describe('requests a page makes after its first answers', () => {
  it('a vehicle page loads its route and the stops of the trip', () => {
    const body = JSON.stringify({ data: { routeId: 'hsl:1009', tripStops: [{ stop: { id: 'hsl:1' } }, { stop: { id: 'hsl:1' } }, { stop: { id: 'hsl:2' } }] } })
    expect(followUpRequests('/transport/vehicles/hsl%3A40%2F1', [{ url: '/api/vehicles/hsl%3A40%2F1', body }])).toEqual(['/api/routes/hsl%3A1009', '/api/stops?id=hsl%3A1%2Chsl%3A2&limit=100'])
  })
  it('other pages make none', () => expect(followUpRequests('/disruptions', [])).toEqual([]))
})
