import { test, expect } from './fixtures.ts'
import type { Page } from '@playwright/test'

const isDark = (page: Page) => page.evaluate<boolean>("document.documentElement.classList.contains('dark')")
const choose = async (page: Page, name: 'Light' | 'Dark' | 'System') => {
  await page.getByRole('button', { name: /^Theme:/ }).click()
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name }).click()
  await page.keyboard.press('Escape')
}
/** Average brightness of a screenshot, 0 to 255. */
async function brightness(page: Page, clip: { x: number; y: number; width: number; height: number }) {
  const png = (await page.screenshot({ clip })).toString('base64')
  return page.evaluate<number>(`(async () => {
    const img = new Image(); img.src = 'data:image/png;base64,${png}'; await img.decode()
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
    const x = c.getContext('2d'); x.drawImage(img, 0, 0)
    const d = x.getImageData(0, 0, c.width, c.height).data
    let s = 0; for (let i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) / 3
    return s / (d.length / 4)
  })()`)
}

test('follows the system setting by default, also when it changes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/docs')
  expect(await isDark(page)).toBe(true)
  await expect(page.getByRole('button', { name: 'Theme: System' })).toBeVisible()
  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(() => isDark(page)).toBe(false)
})

test('a chosen theme is kept after a reload and beats the system setting', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/docs')
  await choose(page, 'Dark')
  expect(await isDark(page)).toBe(true)
  await page.reload()
  expect(await isDark(page)).toBe(true)
  await expect(page.getByRole('button', { name: 'Theme: Dark' })).toBeVisible()
  await choose(page, 'System')
  expect(await isDark(page)).toBe(false)
})

test('the stored theme is applied before the application loads (no flash)', async ({ page }) => {
  await page.addInitScript("localStorage.setItem('finlive-theme', 'dark')")
  // The bundle never arrives: only the inline script in index.html can set the theme.
  await page.route(/\/assets\/.*\.js$/, (route) => route.abort())
  await page.goto('/')
  expect(await isDark(page)).toBe(true)
})

test('the map changes theme in place', async ({ page }) => {
  await page.goto('/transport/trains')
  await page.getByRole('list', { name: 'Trains' }).getByRole('button').first().waitFor()
  const canvas = page.locator('canvas.maplibregl-canvas')
  await canvas.evaluate((el) => el.setAttribute('data-same', 'yes'))
  const clip = { x: 700, y: 300, width: 200, height: 200 }
  await expect.poll(() => brightness(page, clip)).toBeGreaterThan(200)
  await choose(page, 'Dark')
  await expect.poll(() => brightness(page, clip)).toBeLessThan(60)
  await choose(page, 'Light')
  await expect.poll(() => brightness(page, clip)).toBeGreaterThan(200)
  // Same canvas element: the map was recoloured, not created again.
  await expect(canvas).toHaveAttribute('data-same', 'yes')
})

test('the theme options work from the keyboard', async ({ page }) => {
  await page.goto('/docs')
  await page.getByRole('button', { name: /^Theme:/ }).focus()
  await page.keyboard.press('Enter')
  const dark = page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' })
  await expect(page.getByRole('dialog', { name: 'Theme' })).toBeVisible()
  await dark.focus()
  await page.keyboard.press('Space')
  expect(await isDark(page)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Theme: Dark' })).toBeFocused()
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`every control reached by Tab shows a focus indicator (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    for (const path of ['/', '/transport/trains', '/agent', '/network']) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      const missing: string[] = []
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab')
        // Outline, or the ring some shadcn controls use instead.
        const bad = await page.evaluate<string | null>(`(() => {
          const el = document.activeElement
          if (!el || el === document.body) return null
          const s = getComputedStyle(el)
          const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2
          const ring = /(^|\\s)0px 0px 0px [23]px/.test(s.boxShadow)
          return outline || ring ? null : el.outerHTML.slice(0, 160)
        })()`)
        if (bad) missing.push(bad)
      }
      expect(missing, path).toEqual([])
    }
  })
}

test('reduced motion stops looping animations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByText('Live', { exact: true }).first()).toBeVisible()
  const looping = await page.evaluate<number>("document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity).length")
  expect(looping).toBe(0)
})
