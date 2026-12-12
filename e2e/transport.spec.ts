/**
 * Phase 2 end-to-end: the multimodal explorer and pages against the fixture
 * server (Digitraffic JSON + HSL protobuf, time-shifted to now). The e2e
 * build has no Digitransit key, so stop departures use HSL trip updates.
 */
import { test, expect } from './fixtures.ts'

const enc = encodeURIComponent
const MERGED = 'digitraffic-rail:2026-12-11:1632'

test.describe('unified explorer', () => {
  test('shows vehicles of every mode on the map and in the list', async ({ page }) => {
    await page.goto('/transport')
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
    await expect(page.getByTestId('vehicle-count')).toHaveText(/^\d+$/)
    const list = page.getByRole('list', { name: 'Vehicles' }).getByRole('button')
    await expect(list.first()).toBeVisible()
    const texts = await list.allTextContents()
    for (const mode of ['Train', 'Bus', 'Tram', 'Metro', 'Ferry']) expect(texts.some((t) => t.startsWith(mode)), mode).toBe(true)
    // Credits sit behind the map's info button.
    await expect(page.getByText(/Transport data: Fintraffic \/ digitraffic.fi and HSL/)).toBeHidden()
    await page.locator('.maplibregl-ctrl-attrib-button').click()
    await expect(page.getByText(/Transport data: Fintraffic \/ digitraffic.fi and HSL/)).toBeVisible()
  })

  test('mode filter is server-side and kept in the URL', async ({ page }) => {
    await page.goto('/transport')
    const list = page.getByRole('list', { name: 'Vehicles' }).getByRole('button')
    await expect(list.first()).toBeVisible()
    const filtered = page.waitForResponse((r) => r.url().includes('/api/vehicles') && r.url().includes('mode=tram'))
    await page.getByRole('group', { name: 'Mode' }).getByRole('button', { name: /Tram/ }).click()
    await filtered
    await expect(page).toHaveURL(/mode=tram/)
    await expect.poll(async () => (await list.allTextContents()).every((t) => t.startsWith('Tram'))).toBe(true)
    // Reload keeps the filter.
    await page.reload()
    await expect.poll(async () => (await list.allTextContents()).length > 0 && (await list.allTextContents()).every((t) => t.startsWith('Tram'))).toBe(true)
  })

  test('selecting a vehicle opens details with unknown values shown as unknown', async ({ page }) => {
    await page.goto('/transport/trams')
    await page.getByRole('list', { name: 'Vehicles' }).getByRole('button').first().click()
    const panel = page.getByTestId('vehicle-panel')
    await expect(panel).toBeVisible()
    await expect(panel).toContainText('Tram')
    // HSL sends no delay: a dash and an Unknown status, never "On time".
    await expect(panel.getByText('Unknown', { exact: true })).toBeVisible()
    await expect(panel).not.toContainText('On time')
    const follow = panel.getByRole('button', { name: 'Follow on map' })
    await follow.click()
    await expect(panel.getByRole('button', { name: 'Stop following' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL(/selected=hsl/)
    await panel.getByRole('link', { name: 'Details' }).click()
    await expect(page).toHaveURL(/\/transport\/vehicles\/hsl%3A40/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Tram')
  })

  test('a numeric route in a shared link works', async ({ page }) => {
    await page.goto('/transport?mode=tram&route=9')
    await expect(page.getByRole('heading', { name: 'Live transport' })).toBeVisible()
    await expect(page.getByLabel('Route', { exact: true })).toHaveValue('9')
    // Written back as a plain value too, so agents can use the same link.
    await page.getByRole('searchbox').fill('1')
    await expect(page).toHaveURL(/route=9&search=1$/)
  })

  test('mode presets fix the mode and hide the mode filter', async ({ page }) => {
    await page.goto('/transport/buses')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Live buses')
    await expect(page.getByRole('group', { name: 'Mode' })).toHaveCount(0)
    const list = page.getByRole('list', { name: 'Vehicles' }).getByRole('button')
    await expect(list.first()).toBeVisible()
    for (const t of await list.allTextContents()) expect(t).toMatch(/^Bus/)
  })

  test('pause stops live updates', async ({ page }) => {
    await page.goto('/transport/ferries')
    await expect(page.getByTestId('vehicle-count')).toHaveText(/^\d+$/)
    await page.getByRole('button', { name: 'Pause live updates' }).click()
    await expect(page.getByText('Paused', { exact: true })).toBeVisible()
    let polled = false
    page.on('request', (r) => {
      if (r.url().includes('/api/vehicles')) polled = true
    })
    await page.waitForTimeout(11_000)
    expect(polled).toBe(false)
  })
})

test.describe('transport pages', () => {
  test('a merged commuter train shows both provider records', async ({ page }) => {
    await page.goto(`/transport/vehicles/${enc(MERGED)}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('1632')
    await expect(page.getByText('Merged: 2 providers')).toBeVisible()
    await expect(page.getByText(/Linked to HSL 90\/1099 by line H/)).toBeVisible()
    await expect(page.getByRole('cell', { name: '90/1099' })).toBeVisible()
  })

  test('route page lists stops, alerts and live vehicles', async ({ page }) => {
    await page.goto(`/routes/${enc('hsl:31M1')}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('M1')
    await expect(page.getByRole('link', { name: 'Kivenlahti' }).first()).toBeVisible()
    await expect(page.getByText('Additional services during the pre-Christmas party season')).toBeVisible()
    await page.getByRole('link', { name: 'Kivenlahti' }).first().click()
    await expect(page).toHaveURL(/\/stops\/hsl%3A/)
  })

  test('stop page explains that departures are predictions without Digitransit', async ({ page }) => {
    await page.goto(`/stops/${enc('hsl:1113131')}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sörnäinen (M)')
    await expect(page.getByText(/Digitransit is not configured/)).toBeVisible()
    await expect(page.getByText(/HSL trip updates \(predictions only\)/)).toBeVisible()
    await expect(page.getByRole('row').nth(1)).toBeVisible()
  })

  test('disruptions show provider text literally, not as markup', async ({ page }) => {
    await page.goto('/disruptions')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Disruptions')
    await expect(page.getByText('Detour | *Kamppi* <b>closed</b> [click](javascript:alert(1))')).toBeVisible()
    await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0)
    await page.getByRole('button', { name: 'All published' }).click()
    await expect(page.getByText('Ended maintenance')).toBeVisible()
  })

  test('disruptions name their severity and list the most serious first', async ({ page }) => {
    await page.goto('/disruptions')
    const notices = page.locator('#main li').filter({ has: page.getByRole('heading', { level: 3 }) })
    await expect(notices.first()).toContainText('Warning')
    await expect(notices.last()).toContainText('Info')
  })

  test('routes list filters by mode', async ({ page }) => {
    await page.goto('/routes')
    await page.getByRole('group', { name: 'Mode' }).getByRole('button', { name: /Metro/ }).click()
    await expect(page.getByRole('link', { name: /M1B/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /^.*550/ })).toHaveCount(0)
  })

  test('network page adds the multimodal summary', async ({ page }) => {
    await page.goto('/network')
    await expect(page.getByText('Vehicles, all modes')).toBeVisible()
    await expect(page.getByText('Merged trains')).toBeVisible()
    await expect(page.getByRole('rowheader', { name: 'HSL', exact: true })).toBeVisible()
    // The Digitransit source is listed as not configured, not as broken.
    await expect(page.getByRole('row', { name: /Digitransit stop departures/ })).toContainText('disabled')
  })
})

test.describe('agent side', () => {
  test('the inspector accepts Phase 2 pages', async ({ page }) => {
    await page.goto(`/agent?path=${enc('/transport?mode=tram')}`)
    const meta = page.getByTestId('response-meta')
    await expect(meta).toContainText('text/markdown; charset=utf-8')
    await expect(meta).toContainText('200')
    await page.getByRole('tab', { name: 'Raw' }).click()
    await expect(page.locator('pre').first()).toContainText('# Live public transport in Finland')
    // Ids with encoded colons and slashes are inspectable; other shapes are not.
    await page.getByLabel('Custom path').fill(`/transport/vehicles/${enc('hsl:40/106')}`)
    await expect(page.getByRole('button', { name: 'Use', exact: true })).toBeEnabled()
    await page.getByLabel('Custom path').fill('/api/vehicles')
    await expect(page.getByRole('button', { name: 'Use', exact: true })).toBeDisabled()
  })

  test('Phase 2 URLs negotiate HTML, Markdown and JSON', async ({ request }) => {
    const path = `/transport/vehicles/${enc(MERGED)}`
    const html = await request.get(path, { headers: { Accept: 'text/html' } })
    expect(html.headers()['content-type']).toContain('text/html')
    const md = await request.get(path, { headers: { Accept: 'text/markdown' } })
    expect(await md.text()).toContain('Identity: merged')
    const json = await request.get(path, { headers: { Accept: 'application/json' } })
    expect((await json.json()).data.identity).toBe('merged')
    const llms = await (await request.get('/llms.txt')).text()
    expect(llms).toContain('/api/vehicles')
    expect(llms).toContain('not detection of AI agents')
  })
})
