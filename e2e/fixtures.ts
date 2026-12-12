import { test as base, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

export const meta = JSON.parse(readFileSync(new URL('../tests/fixtures/digitraffic/meta.json', import.meta.url), 'utf8')) as {
  detail: { date: string; number: number }
}

/** Minimal offline basemap: tests must not depend on OpenFreeMap being reachable. */
const STYLE = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f2f0e7' } }],
}

export const test = base.extend({
  page: async ({ page }, provide) => {
    await page.route('https://tiles.openfreemap.org/**', (route) => {
      const url = route.request().url()
      if (url.includes('/styles/')) return route.fulfill({ json: STYLE })
      return route.fulfill({ status: 200, body: '' })
    })
    await provide(page)
  },
})

export { expect }
