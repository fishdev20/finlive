/**
 * Partial provider failure, end to end: the same build served with HSL's
 * realtime feeds answering 503 (scripts/serve-partial.mjs). Railway data must
 * keep working, and every page must say what is missing.
 */
import { test, expect } from './fixtures.ts'

test.use({ baseURL: 'http://localhost:4175' })

test('the live map keeps its trains and says HSL is missing', async ({ page }) => {
  await page.goto('/transport')
  const list = page.getByRole('list', { name: 'Vehicles' }).getByRole('button')
  await expect(list.first()).toBeVisible({ timeout: 15_000 })
  for (const t of await list.allTextContents()) expect(t).toMatch(/^Train/)
  await expect(page.getByText('Partial data').first()).toBeVisible()
  await expect(page.getByText(/HSL realtime data is unavailable/).first()).toBeVisible()
  await expect(page.getByText('Service alerts are unavailable.')).toBeVisible({ timeout: 20_000 })
})

test('a mode only HSL has shows an error with a retry, not an empty list', async ({ page }) => {
  await page.goto('/transport/buses')
  await expect(page.getByRole('button', { name: /retry|try again/i }).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/No vehicles match/)).toHaveCount(0)
})

test('the network page names the failed provider', async ({ page }) => {
  await page.goto('/network')
  await expect(page.getByRole('row', { name: /HSL vehicle positions/ })).toContainText('error', { timeout: 20_000 })
  await expect(page.getByRole('row', { name: /Live vehicles \(GraphQL\)/ })).toContainText('ok')
})

test('a route page still shows the static route', async ({ page }) => {
  await page.goto(`/routes/${encodeURIComponent('hsl:31M1')}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('M1', { timeout: 20_000 })
  await expect(page.getByRole('link', { name: 'Kivenlahti' }).first()).toBeVisible()
  await expect(page.getByText(/active vehicles are unknown/)).toBeVisible()
})

test('Markdown for agents carries the same warning', async ({ request }) => {
  const md = await (await request.get('/transport', { headers: { Accept: 'text/markdown' } })).text()
  expect(md).toMatch(/Warning:\*\* HSL realtime data is unavailable/)
  expect(md).toContain('/transport/vehicles/digitraffic-rail')
})
