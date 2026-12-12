import { test, expect, meta } from './fixtures.ts'

const id = encodeURIComponent
const CHILD_PAGES: Array<[path: string, parent: string]> = [
  [`/transport/trains/${meta.detail.date}/${meta.detail.number}`, '/transport/trains'],
  ['/stations/HKI', '/transport/trains'],
  [`/transport/vehicles/${id('hsl:90/1099')}`, '/transport'],
  [`/stops/${id('hsl:1113131')}`, '/transport'],
  [`/routes/${id('hsl:31M1')}`, '/routes'],
]

for (const [path, parent] of CHILD_PAGES)
  test(`back goes to ${parent} when ${path} was opened directly`, async ({ page }) => {
    await page.goto(path)
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expect.poll(() => new URL(page.url()).pathname).toBe(parent)
  })

test('back returns to the previous page with its filters', async ({ page }) => {
  await page.goto('/transport?route=hsl%3A31M1')
  await page.evaluate('window.sameDocument = true')
  await page.getByRole('list', { name: 'Vehicles' }).getByRole('button').first().click()
  await page.getByTestId('vehicle-panel').locator('a[href^="/transport/vehicles/"]').click()
  await expect(page).toHaveURL(/\/transport\/vehicles\//)
  await page.getByRole('link', { name: 'Back', exact: true }).click()
  await expect(page).toHaveURL(/\/transport\?.*route=hsl%3A31M1/)
  expect(await page.evaluate('window.sameDocument')).toBe(true)
})

test('unknown items and top-level pages', async ({ page }) => {
  await page.goto('/stations/NOPE')
  await expect(page.getByRole('heading', { name: 'Unknown station' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Back', exact: true })).toBeVisible()
  await page.goto('/routes')
  await expect(page.locator('h1')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Back', exact: true })).toHaveCount(0)
})
