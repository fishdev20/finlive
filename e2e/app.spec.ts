import { test, expect, meta } from './fixtures.ts'

test.describe('landing', () => {
  test('shows branding, live stats and navigates to the map', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Finland')
    await expect(page.getByText('One network, two interfaces')).toBeVisible()
    // Live statistics come from the fixture upstream.
    await expect(page.getByText('Trains moving').locator('..')).toContainText(/\d+/)
    await page.getByRole('link', { name: /Open live trains/i }).first().click()
    await expect(page).toHaveURL(/\/transport\/trains$/)
  })
})

test.describe('live railway map', () => {
  test('loads trains onto the map and lists them', async ({ page }) => {
    await page.goto('/transport/trains')
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
    await expect(page.getByTestId('vehicle-count')).toHaveText(/^\d+$/)
    const count = Number(await page.getByTestId('vehicle-count').textContent())
    expect(count).toBeGreaterThan(5)
    await expect(page.getByRole('list', { name: 'Trains' }).getByRole('button')).toHaveCount(count)
    // Credits sit behind the map's info button.
    await expect(page.getByText(/Rail data and track geometry: Fintraffic/)).toBeHidden()
    await page.locator('.maplibregl-ctrl-attrib-button').click()
    await expect(page.getByText(/Rail data and track geometry: Fintraffic/)).toBeVisible()
  })

  test('filters by train type and delay status (server-side)', async ({ page }) => {
    await page.goto('/transport/trains')
    const list = page.getByRole('list', { name: 'Trains' }).getByRole('button')
    await expect(list.first()).toBeVisible()
    const total = await list.count()

    const filtered = page.waitForResponse((r) => r.url().includes('/api/trains') && r.url().includes('trainType=IC'))
    await page.getByRole('button', { name: /^IC \d+$/ }).click()
    await filtered
    await expect.poll(() => list.count()).toBeLessThan(total)
    for (const text of await list.allTextContents()) expect(text).toMatch(/^IC \d+/)

    await page.getByRole('group', { name: 'Delay status' }).getByRole('button', { name: 'Delayed' }).click()
    await expect.poll(() => page.url()).toContain('/transport/trains')
    await expect.poll(async () => (await list.allTextContents()).every((t) => /\+\d+ min/.test(t))).toBe(true)

    await page.getByRole('button', { name: 'Reset filters' }).click()
    await expect.poll(() => list.count()).toBe(total)
  })

  test('selecting a train opens its details and links to the timetable', async ({ page }) => {
    await page.goto('/transport/trains')
    await page.getByRole('searchbox', { name: 'Search' }).fill(String(meta.detail.number))
    const item = page.getByRole('list', { name: 'Trains' }).getByRole('button').first()
    await expect(item).toContainText(String(meta.detail.number))
    await item.click()
    const panel = page.getByTestId('vehicle-panel')
    await expect(panel).toBeVisible()
    await expect(panel).toContainText(String(meta.detail.number))
    await expect(panel).toContainText('km/h')
    // The route is map-matched onto the track network (static asset), not drawn station to station.
    await expect(panel).toContainText('scheduled route along the track')
    await panel.getByRole('link', { name: 'Timetable' }).click()
    await expect(page).toHaveURL(new RegExp(`/transport/trains/${meta.detail.date}/${meta.detail.number}$`))
  })
})

test.describe('train details', () => {
  test('shows identity, status, position and timetable', async ({ page }) => {
    await page.goto(`/transport/trains/${meta.detail.date}/${meta.detail.number}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(String(meta.detail.number))
    await expect(page.getByText(`digitraffic-rail:${meta.detail.date}:${meta.detail.number}`)).toBeVisible()
    await expect(page.getByText('Current speed')).toBeVisible()
    // Timeline: exactly one current stop, named in words, with passed stops before it.
    const current = page.locator('tr[aria-current="step"]')
    await expect(current).toHaveCount(1)
    await expect(current).toContainText(/Next|At station/)
    await expect(page.locator('[data-slot=timeline-stop][data-state=passed]').first()).toBeVisible()
    const rows = page.getByRole('table').getByRole('row')
    expect(await rows.count()).toBeGreaterThan(3)
    await expect(page.getByRole('link', { name: 'Agent representation' })).toHaveAttribute('href', /\/agent\?path=/)
  })

  test('unknown trains show a not-found state', async ({ page }) => {
    await page.goto(`/transport/trains/${meta.detail.date}/424242`)
    await expect(page.getByRole('heading', { name: 'Train not found' })).toBeVisible()
  })

  test('station page lists departures', async ({ page }) => {
    await page.goto('/stations/HKI')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Helsinki')
    await expect(page.getByRole('heading', { name: 'Departures' })).toBeVisible()
  })
})

test.describe('agent inspector', () => {
  test('switches representations with real requests', async ({ page }) => {
    await page.goto('/agent?path=/network')
    const meta = page.getByTestId('response-meta')
    await expect(meta).toContainText('text/markdown; charset=utf-8')
    await expect(meta).toContainText('Accept')
    await expect(meta).toContainText('200')

    await page.getByRole('group', { name: 'Accept header' }).getByRole('button', { name: 'JSON' }).click()
    await expect(meta).toContainText('application/json; charset=utf-8')
    await page.getByRole('tab', { name: 'Raw' }).click()
    await expect(page.locator('pre').first()).toContainText('"resource":"network"')

    await page.getByRole('group', { name: 'Accept header' }).getByRole('button', { name: 'HTML' }).click()
    await expect(meta).toContainText('text/html; charset=utf-8')
  })

  test('compare mode measures all three representations', async ({ page }) => {
    await page.goto('/agent?path=/transport/trains')
    await page.getByRole('checkbox', { name: 'Compare all three representations' }).check()
    const table = page.getByTestId('comparison')
    await expect(table).toBeVisible()
    await expect(table).toContainText('text/html')
    await expect(table).toContainText('text/markdown')
    await expect(table).toContainText('application/json')
    await expect(page.getByText('What a browser downloads for the same information')).toBeVisible()
  })

  test('rejects paths outside the allowlist', async ({ page }) => {
    await page.goto('/agent')
    await page.getByLabel('Custom path').fill('//evil.example/x')
    await expect(page.getByRole('button', { name: 'Use' })).toBeDisabled()
    await page.getByLabel('Custom path').fill('/api/health')
    await expect(page.getByRole('button', { name: 'Use' })).toBeDisabled()
  })
})

test.describe('loading and error states', () => {
  test('shows a pixel loader while data is pending', async ({ page }) => {
    await page.route('**/api/network', async (route) => {
      await new Promise((r) => setTimeout(r, 1500))
      await route.continue()
    })
    await page.goto('/network')
    await expect(page.getByRole('status').filter({ hasText: 'Loading' }).first()).toBeVisible()
  })

  test('shows an error state when the API fails', async ({ page }) => {
    await page.route('**/api/network', (route) =>
      route.fulfill({ status: 502, json: { error: { status: 502, code: 'UPSTREAM_UNAVAILABLE', message: 'Digitraffic responded 503' } } }),
    )
    await page.goto('/network')
    await expect(page.getByRole('alert')).toContainText('Digitraffic responded 503', { timeout: 15_000 })
  })
})

test.describe('dual interface over HTTP', () => {
  test('the same URL serves HTML, Markdown and JSON', async ({ request }) => {
    for (const [accept, type] of [
      ['text/html', 'text/html'],
      ['text/markdown', 'text/markdown'],
      ['application/json', 'application/json'],
    ]) {
      const res = await request.get('/transport/trains', { headers: { Accept: accept } })
      expect(res.status()).toBe(200)
      expect(res.headers()['content-type']).toContain(type)
      expect(res.headers()['vary']).toContain('Accept')
    }
    expect((await request.get('/transport/trains', { headers: { Accept: 'image/png' } })).status()).toBe(406)
    const api404 = await request.get('/api/nope', { headers: { Accept: 'text/html' } })
    expect(api404.status()).toBe(404)
    expect(api404.headers()['content-type']).toContain('application/json')
  })

  test('static assets bypass negotiation', async ({ request }) => {
    const res = await request.get('/favicon.svg', { headers: { Accept: 'text/markdown' } })
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toContain('image/svg+xml')
  })
})
