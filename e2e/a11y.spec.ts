import AxeBuilder from '@axe-core/playwright'
import { test, expect, meta } from './fixtures.ts'

/**
 * Automated WCAG 2.2 A and AA rules on every page in both themes. axe finds
 * only part of what the guidelines ask, so passing is not proof of conformance.
 */
const id = encodeURIComponent
const PATHS = [
  '/', '/transport', '/transport/trains', `/transport/trains/${meta.detail.date}/${meta.detail.number}`, `/transport/vehicles/${id('hsl:90/1099')}`,
  '/stations/HKI', `/stops/${id('hsl:1113131')}`, '/routes', `/routes/${id('hsl:31M1')}`, '/network', '/disruptions', '/agent', '/docs', '/design-system', '/no-such-page',
]
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme, contextOptions: { reducedMotion: 'reduce' } })
    const check = async (page: import('@playwright/test').Page) => {
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
      return violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} — ${n.any[0]?.message ?? n.failureSummary}`))
    }
    for (const path of PATHS) {
      test(`axe: ${path}`, async ({ page }) => {
        await page.goto(path)
        await expect(page.locator('h1').first()).toBeVisible()
        await page.waitForLoadState('networkidle')
        expect(await page.evaluate<boolean>("document.documentElement.classList.contains('dark')")).toBe(colorScheme === 'dark')
        expect(await check(page)).toEqual([])
      })
    }
    for (const [path, list] of [['/transport', 'Vehicles'], ['/transport/trains', 'Trains']] as const) {
      test(`axe: ${path} with a selection`, async ({ page }) => {
        await page.goto(path)
        await page.getByRole('list', { name: list }).getByRole('button').first().click()
        await expect(page.getByTestId('vehicle-panel')).toBeVisible()
        expect(await check(page)).toEqual([])
      })
    }
    test('axe: header popovers', async ({ page }) => {
      await page.goto('/docs')
      await page.getByRole('button', { name: /^Theme:/ }).click()
      await expect(page.getByRole('dialog', { name: 'Theme' })).toBeVisible()
      expect(await check(page)).toEqual([])
    })
  })
}
