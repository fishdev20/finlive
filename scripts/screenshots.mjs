/**
 * Screenshots of every page on desktop and mobile, from the deterministic fixtures.
 * Needs an e2e build in dist/ (VITE_SHOWCASE=1 CLOUDFLARE_ENV=e2e pnpm exec vite build). The basemap is the real one.
 *
 *   node scripts/screenshots.mjs docs/screenshots/before light
 *   node scripts/screenshots.mjs docs/screenshots/after light,dark [page,page]
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium, devices } from '@playwright/test'

const [out, themes = 'light', only] = process.argv.slice(2)
if (!out) throw new Error('usage: screenshots.mjs <dir> [light,dark] [page,page]')
const PORT = 4175
const meta = JSON.parse(readFileSync(new URL('../tests/fixtures/digitraffic/meta.json', import.meta.url), 'utf8'))
const id = encodeURIComponent

/** A list row to press first, so the details panel and the selected marker are visible. */
const pickRow = (list) => async (page) => {
  await page.getByRole('list', { name: list }).getByRole('button').first().click()
  await page.getByTestId('vehicle-panel').waitFor()
}
const PAGES = [
  { name: 'landing', path: '/', full: true },
  { name: 'transport', path: '/transport' },
  { name: 'transport-selected', path: '/transport', act: pickRow('Vehicles') },
  { name: 'trains', path: '/transport/trains' },
  { name: 'trains-selected', path: '/transport/trains', act: pickRow('Trains') },
  { name: 'train', path: `/transport/trains/${meta.detail.date}/${meta.detail.number}`, full: true },
  { name: 'vehicle', path: `/transport/vehicles/${id('hsl:90/1099')}`, full: true },
  { name: 'station', path: '/stations/HKI', full: true },
  { name: 'stop', path: `/stops/${id('hsl:1113131')}`, full: true },
  { name: 'routes', path: '/routes' },
  { name: 'route', path: `/routes/${id('hsl:31M1')}`, full: true },
  { name: 'network', path: '/network', full: true },
  { name: 'disruptions', path: '/disruptions', full: true },
  { name: 'agent', path: '/agent', full: true },
  { name: 'docs', path: '/docs', full: true },
  // Only in builds with VITE_SHOWCASE=1.
  ...(process.env.VITE_SHOWCASE === '1' ? [{ name: 'design-system', path: '/design-system', full: true }] : []),
].filter((p) => !only || only.split(',').includes(p.name))

const children = [
  spawn('node', ['scripts/fixture-server.mjs', '4599'], { stdio: 'ignore' }),
  spawn('node_modules/.bin/vite', ['preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { stdio: 'ignore', env: { ...process.env, CLOUDFLARE_ENV: 'e2e' } }),
]
const base = `http://localhost:${PORT}`
try {
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break
    if (i > 60) throw new Error('preview server did not start')
    await new Promise((r) => setTimeout(r, 500))
  }
  // Real GPU on macOS: the software renderer leaves a hole in the map canvas behind an opaque panel.
  const browser = await chromium.launch(process.platform === 'darwin' ? { channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu'] } : {})
  for (const theme of themes.split(','))
    for (const [device, use] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['mobile', devices['Pixel 7']]]) {
      const dir = `${out}/${theme}/${device}`
      mkdirSync(dir, { recursive: true })
      const context = await browser.newContext({ ...use, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: 'reduce' })
      for (const p of PAGES) {
        const page = await context.newPage()
        await page.goto(base + p.path)
        await page.locator('h1').first().waitFor()
        await page.waitForLoadState('networkidle').catch(() => {})
        await p.act?.(page)
        await page.waitForTimeout(1200)
        if (p.full) {
          // Not fullPage: that resizes the page during the shot, and embedded maps are caught before they redraw.
          const height = await page.evaluate(() => document.documentElement.scrollHeight)
          await page.setViewportSize({ width: page.viewportSize().width, height })
          await page.waitForTimeout(1000)
        }
        await page.screenshot({ path: `${dir}/${p.name}.jpg`, type: 'jpeg', quality: 82 })
        await page.close()
        console.log(`${theme}/${device}/${p.name}`)
      }
      await context.close()
    }
  await browser.close()
} finally {
  for (const c of children) c.kill()
}
