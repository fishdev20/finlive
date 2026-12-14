/**
 * Phase 2 end-to-end: the multimodal explorer and pages against the fixture
 * server (Digitraffic JSON + HSL protobuf, time-shifted to now). The e2e
 * build has no Digitransit key, so stop departures use HSL trip updates.
 */
import { test, expect, meta } from './fixtures.ts'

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

  test('a search without matches says so and can be reset', async ({ page }) => {
    await page.goto('/transport?search=zzzz')
    await expect(page.getByText('No vehicles match.')).toBeVisible()
    await expect(page.getByTestId('vehicle-count')).toHaveText('0')
    await page.getByRole('button', { name: 'Reset' }).click()
    await expect(page.getByRole('list', { name: 'Vehicles' }).getByRole('button').first()).toBeVisible()
  })

  test('following moves the map with the vehicle', async ({ page }) => {
    // The fixtures stand still, so the selected tram is moved 11 km north between two polls.
    let id = ''
    let shift = 0
    await page.route('**/api/vehicles?*', async (route) => {
      const res = await route.fetch()
      const doc = await res.json()
      for (const v of doc.data) if (v.id === id) v.latitude += shift
      await route.fulfill({ response: res, json: doc })
    })
    await page.goto('/transport/trams')
    const list = page.getByRole('list', { name: 'Vehicles' }).getByRole('button')
    await list.first().click()
    await expect(page).toHaveURL(/selected=hsl/)
    id = new URL(page.url()).searchParams.get('selected')!
    await page.getByRole('checkbox', { name: /in view only/ }).click()
    await page.getByTestId('vehicle-panel').getByRole('button', { name: 'Follow on map' }).click()
    // "In view only" lists what the map shows, so it tells where the map is.
    const selected = list.and(page.locator('[aria-pressed=true]'))
    await expect(selected).toHaveCount(1)
    shift = 0.1
    await page.getByRole('button', { name: 'Refresh now' }).click()
    await expect.poll(() => list.count()).toBe(1)
    await expect(selected).toHaveCount(1)
    // Without follow, the map stays when the vehicle moves on.
    await page.getByTestId('vehicle-panel').getByRole('button', { name: 'Stop following' }).click()
    shift = 0.3
    await page.getByRole('button', { name: 'Refresh now' }).click()
    await expect(page.getByText('No vehicles match in this view.')).toBeVisible()
  })

  test('stops appear when zoomed in, and a click opens the stop', async ({ page }) => {
    await page.goto('/transport/ferries')
    const note = page.getByTestId('stops-note')
    await expect(note).toHaveText('Stops: zoom in to see them')
    const answer = page.waitForResponse((r) => r.url().includes('/api/stops?bbox='))
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: 'Zoom in' }).click()
      await page.waitForTimeout(500)
    }
    await answer
    await expect(note).toHaveText(/^Stops: \d+ around this view$/)
    await page.getByRole('checkbox', { name: 'Stops on map' }).click()
    await expect(note).toHaveCount(0)
  })

  test('a stop marker on the map opens the stop page', async ({ page }) => {
    await page.goto('/transport/metro')
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
    await expect(page.getByTestId('stops-note')).toBeVisible()
    const answer = page.waitForResponse((r) => r.url().includes('/api/stops?bbox='))
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: 'Zoom in' }).click()
      await page.waitForTimeout(500)
    }
    const { data } = (await (await answer).json()) as { data: { id: string; latitude: number; longitude: number }[] }
    await expect(page.getByTestId('stops-note')).toHaveText(/around this view/)
    // Where each stop is on screen: web mercator at the known centre and zoom.
    const box = (await page.locator('canvas.maplibregl-canvas').boundingBox())!
    const size = 512 * 2 ** 13
    const x = (lon: number) => ((lon + 180) / 360) * size
    const y = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * size
    const at = data
      .map((s) => ({ id: s.id, x: box.x + box.width / 2 + x(s.longitude) - x(24.94), y: box.y + box.height / 2 + y(s.latitude) - y(60.19) }))
      // Clear of the panel buttons and the legend.
      .filter((p) => p.x > box.x + 330 && p.x < box.x + box.width - 80 && p.y > box.y + 80 && p.y < box.y + box.height - 60)
    expect(at.length).toBeGreaterThan(0)
    await page.mouse.click(at[0]!.x, at[0]!.y)
    await expect(page).toHaveURL(/\/stops\/hsl%3A/)
  })

  test('a service alert can be chosen to show its routes', async ({ page }) => {
    await page.goto('/transport?mode=metro')
    await page.getByRole('button', { name: /^Service alerts/ }).click()
    const alert = page.getByRole('list', { name: 'Service alerts' }).getByRole('button').first()
    const shape = page.waitForResponse((r) => /\/api\/routes\/hsl%3A31M/.test(r.url()))
    await alert.click()
    expect((await shape).ok()).toBe(true)
    await expect(alert).toHaveAttribute('aria-pressed', 'true')
    await alert.click()
    await expect(alert).toHaveAttribute('aria-pressed', 'false')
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

  test('a vehicle page shows its route and the stops of the trip', async ({ page }) => {
    await page.goto('/transport/trams')
    await page.getByRole('list', { name: 'Vehicles' }).getByRole('button').first().click()
    await page.getByTestId('vehicle-panel').getByRole('link', { name: 'Details' }).click()
    await expect(page.getByText('Route: HSL shape')).toBeVisible()
    const trip = page.getByRole('region', { name: 'Stops of this trip' })
    await expect(trip.locator('[aria-current=step]')).toHaveCount(1)
    await expect(trip.locator('[aria-current=step]')).toBeInViewport()
    // HSL's realtime feed has no timetable: no empty columns that suggest one.
    await expect(trip.getByRole('columnheader', { name: 'Scheduled' })).toHaveCount(0)
    await trip.locator('[aria-current=step]').getByRole('link').click()
    await expect(page).toHaveURL(/\/stops\/hsl%3A/)
  })

  test('a train page in the explorer says its route is inferred and lists scheduled stops', async ({ page }) => {
    await page.goto(`/transport/vehicles/${enc(`digitraffic-rail:${meta.detail.date}:${meta.detail.number}`)}`)
    await expect(page.getByText(/^Route: inferred/)).toBeVisible()
    await expect(page.getByRole('region', { name: 'Stops of this trip' }).getByRole('columnheader', { name: 'Scheduled' })).toBeVisible()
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
    const table = page.getByTestId('response-meta')
    await expect(table).toContainText('text/markdown; charset=utf-8')
    await expect(table).toContainText('200')
    await page.getByRole('tab', { name: 'Raw' }).click()
    await expect(page.locator('pre').first()).toContainText('# Live public transport in Finland')
    // Ids with encoded colons and slashes are inspectable; other shapes are not.
    await page.getByLabel('Custom path').fill(`/transport/vehicles/${enc('hsl:40/106')}`)
    await expect(page.getByRole('button', { name: 'Use', exact: true })).toBeEnabled()
    await page.getByLabel('Custom path').fill('/api/vehicles')
    await expect(page.getByRole('button', { name: 'Use', exact: true })).toBeDisabled()
  })

  test('the inspector shows every response header and the applied filters', async ({ page }) => {
    await page.goto(`/agent?path=${enc('/transport?mode=tram&limit=3')}`)
    const table = page.getByTestId('response-meta')
    await expect(table.getByRole('row', { name: /Applied filters/ })).toContainText('mode=tram')
    await expect(table.getByRole('row', { name: /Applied filters/ })).toContainText('limit=3')
    const headers = page.getByTestId('response-headers')
    await headers.getByRole('button', { name: /Response headers/ }).click()
    for (const name of ['cache-control', 'content-type', 'link', 'vary', 'x-data-freshness', 'x-request-id', 'x-resource-records']) await expect(headers.getByText(name, { exact: true })).toBeVisible()
    await page.getByRole('checkbox', { name: /Compare all three/ }).click()
    await expect(page.getByTestId('comparison').getByRole('row', { name: /Applied filters/ })).toContainText('mode=tram')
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
