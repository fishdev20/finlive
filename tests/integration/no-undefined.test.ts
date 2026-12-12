import { expect, it } from 'vitest'
import { testApp, meta } from '../helpers'
it('no representation renders the string "undefined"', async () => {
  const t = testApp()
  for (const p of ['/', '/transport/trains', `/transport/trains/${meta.detail.date}/${meta.detail.number}`, '/stations/HKI', '/network', '/transport', '/transport/buses', '/routes', '/routes/hsl%3A31M1', '/stops/hsl%3A1113131', '/disruptions', '/transport/vehicles/hsl%3A22%2F999']) {
    for (const a of ['text/markdown', 'application/json']) {
      const body = await (await t.request(p, a)).text()
      expect(body.includes('undefined'), `${p} ${a}`).toBe(false)
    }
  }
})
