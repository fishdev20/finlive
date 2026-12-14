import type { Locator, Page } from '@playwright/test'
import { test, expect, meta } from './fixtures.ts'

// Runs in the "mobile" project (Pixel 7 viewport).
test('mobile navigation menu opens and navigates', async ({ page }) => {
  await page.goto('/')
  const menu = page.getByRole('button', { name: 'Open menu' })
  await expect(menu).toBeVisible()
  await menu.click()
  await page.locator('#mobile-nav').getByRole('link', { name: 'Network' }).click()
  await expect(page).toHaveURL(/\/network$/)
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible()
})

test('map page stacks map above the train list on mobile', async ({ page }) => {
  await page.goto('/transport/trains')
  const map = page.locator('canvas.maplibregl-canvas')
  await expect(map).toBeVisible()
  const list = page.getByRole('list', { name: 'Trains' })
  await expect(list.getByRole('button').first()).toBeVisible()
  const mapBox = await map.boundingBox()
  const sidebar = await page.locator('#map-sidebar').boundingBox()
  expect(mapBox!.y).toBeLessThan(sidebar!.y)
  // Legend starts collapsed so it does not cover the map.
  await expect(page.getByRole('button', { name: /Legend/ })).toHaveAttribute('aria-expanded', 'false')
})

test('no horizontal overflow on content pages', async ({ page }) => {
  const id = encodeURIComponent
  const paths = ['/', '/network', '/agent', '/docs', '/routes', '/disruptions', '/stations/HKI', `/transport/trains/${meta.detail.date}/${meta.detail.number}`, `/transport/vehicles/${id('hsl:90/1099')}`, `/stops/${id('hsl:1113131')}`, `/routes/${id('hsl:31M1')}`]
  // Compare with the device width, not window.innerWidth: mobile browsers widen innerWidth to fit overflowing content.
  const device = page.viewportSize()!.width
  for (const path of paths) {
    await page.goto(path)
    await expect(page.locator('h1').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(await page.evaluate<number>('Math.max(window.innerWidth, document.documentElement.scrollWidth)'), path).toBeLessThanOrEqual(device)
  }
})

test('menu is a dropdown over the page and holds the references', async ({ page }) => {
  await page.goto('/network')
  const main = page.locator('#main')
  const before = (await main.boundingBox())!.y
  const button = page.getByRole('button', { name: 'Open menu' })
  const trigger = (await button.boundingBox())!
  await button.click()
  const menu = page.getByRole('dialog', { name: 'Menu' })
  await expect(menu).toBeVisible()
  expect((await main.boundingBox())!.y).toBe(before)
  expect((await menu.boundingBox())!.y).toBeGreaterThanOrEqual(trigger.y + trigger.height)
  for (const name of ['Fintraffic / digitraffic.fi', 'HSL open data', 'OpenStreetMap', '/llms.txt', '/openapi.json']) {
    await expect(menu.getByRole('link', { name })).toHaveCount(1)
  }
  await expect(page.locator('footer')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
})

/** A real touch drag, the way a finger moves a drawer. */
async function drag(page: Page, fromY: number, toY: number) {
  const cdp = await page.context().newCDPSession(page)
  const x = page.viewportSize()!.width / 2
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x, y }] })
  await touch('touchStart', fromY)
  for (let i = 1; i <= 12; i++) {
    await touch('touchMove', fromY + ((toY - fromY) * i) / 12)
    await page.waitForTimeout(20)
  }
  await page.waitForTimeout(150) // Let go at rest, not as a flick.
  await touch('touchEnd')
}

const top = async (l: Locator) => Math.round((await l.boundingBox())?.y ?? -1)

for (const [path, id, list, close] of [
  ['/transport', '#transport-sidebar', 'Vehicles', 'Close vehicle details'],
  ['/transport/trains', '#map-sidebar', 'Trains', 'Close train details'],
] as const) {
  test(`${path}: the list is a drawer with three positions and never goes away`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await page.goto(path)
    const drawer = page.locator(id)
    await expect(page.getByRole('list', { name: list }).getByRole('button').first()).toBeInViewport()
    // Opening the page must not raise the keyboard.
    expect(await page.evaluate<string>('document.activeElement.tagName')).toBe('BODY')
    await expect.poll(() => top(drawer)).toBe(333)
    await drag(page, 342, 100)
    await expect.poll(() => top(drawer)).toBe(60)
    await drag(page, 68, 340)
    await expect.poll(() => top(drawer)).toBe(333)
    await drag(page, 342, 630)
    await expect.poll(() => top(drawer)).toBe(599)
    await drag(page, 606, 664)
    await expect.poll(() => top(drawer)).toBe(599)
    await page.getByRole('button', { name: 'Show list' }).tap()
    await expect.poll(() => top(drawer)).toBe(333)
  })

  test(`${path}: details open in a drawer above the list, close by button or swipe`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await page.goto(path)
    const first = page.getByRole('list', { name: list }).getByRole('button').first()
    const panel = page.getByTestId('vehicle-panel')
    const closeButton = page.getByRole('button', { name: close })
    await first.tap()
    await expect(closeButton).toBeInViewport()
    await expect.poll(() => top(panel)).toBe(334)
    const map = (await page.locator('canvas.maplibregl-canvas').boundingBox())!
    expect(await top(panel)).toBeGreaterThanOrEqual(map.y + map.height - 2)
    // Painted above the list. Hit testing skips the inert list, so it has to take part for this check.
    expect(
      await page.evaluate<boolean>(`(() => {
        const covered = document.querySelector('${id}')
        covered.inert = false
        const hit = document.elementFromPoint(187, 500)
        covered.inert = true
        return Boolean(hit.closest('[data-testid=vehicle-panel]'))
      })()`),
    ).toBe(true)
    // Both drawers live in the explorer, so they also show in fullscreen.
    await expect(page.locator('#main [data-slot=drawer-popup]')).toHaveCount(2)
    await closeButton.tap()
    await expect(panel).toHaveCount(0)
    await first.tap()
    await expect.poll(() => top(panel)).toBe(334)
    await drag(page, 342, 640)
    await expect(panel).toHaveCount(0)
  })

  test(`${path}: map credits stay behind the info button`, async ({ page }) => {
    await page.goto(path)
    const credits = page.locator('.maplibregl-ctrl-attrib-inner')
    await page.waitForLoadState('networkidle')
    await expect(credits).toBeHidden()
    await page.locator('.maplibregl-ctrl-attrib-button').tap()
    await expect(credits).toContainText('CC BY 4.0')
  })
}

test('explorer filters start collapsed and open on demand', async ({ page }) => {
  await page.goto('/transport')
  const modes = page.getByRole('group', { name: 'Mode', exact: true })
  await expect(page.getByRole('list', { name: 'Vehicles' }).getByRole('button').first()).toBeInViewport()
  await expect(modes.first()).toBeHidden()
  await page.getByRole('button', { name: 'Filters' }).tap()
  await expect(modes.first()).toBeVisible()
})

test('explorer stacks map above the vehicle list on mobile', async ({ page }) => {
  await page.goto('/transport')
  const map = page.locator('canvas.maplibregl-canvas')
  await expect(map).toBeVisible()
  await expect(page.getByRole('list', { name: 'Vehicles' }).getByRole('button').first()).toBeVisible()
  expect((await map.boundingBox())!.y).toBeLessThan((await page.locator('#transport-sidebar').boundingBox())!.y)
})

test('theme can be changed from the menu', async ({ page }) => {
  await page.goto('/network')
  await page.getByRole('button', { name: 'Open menu' }).tap()
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).tap()
  expect(await page.evaluate<boolean>("document.documentElement.classList.contains('dark')")).toBe(true)
})
