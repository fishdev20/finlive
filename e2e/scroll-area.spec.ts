import { test, expect } from './fixtures.ts'

test('a scroll area fades only the edges that hide content', async ({ page }) => {
  await page.goto('/design-system')
  const viewport = page.locator('#cards-and-scroll-area [data-slot=scroll-area-viewport]')
  await expect(viewport).toBeVisible()
  const scrollTo = (top: number) => page.evaluate(`document.querySelector('#cards-and-scroll-area [data-slot=scroll-area-viewport]').scrollTop = ${top}`)
  // The two middle stops of the mask are where the fades end.
  const fade = (top: string, bottom: string) => new RegExp(`rgb\\(0, 0, 0\\) ${top}, rgb\\(0, 0, 0\\) ${bottom},`)
  const NO_TOP = '0px', TOP = '24px', BOTTOM = 'calc\\(100% - 24px\\)', NO_BOTTOM = '(100%|calc\\(100% - 0px\\))'

  await expect(viewport).toHaveCSS('mask-image', fade(NO_TOP, BOTTOM))
  await scrollTo(60)
  await expect(viewport).toHaveCSS('mask-image', fade(TOP, BOTTOM))
  await scrollTo(9999)
  await expect(viewport).toHaveCSS('mask-image', fade(TOP, NO_BOTTOM))
})

test('the focus line of a scroll area is not faded', async ({ page }) => {
  await page.goto('/design-system')
  const viewport = page.locator('#cards-and-scroll-area [data-slot=scroll-area-viewport]')
  await expect(viewport).toBeVisible()
  await page.keyboard.press('Tab') // from here on the browser shows keyboard focus
  await viewport.focus()
  await expect(viewport).toHaveCSS('outline-style', 'solid')
  await expect(viewport).toHaveCSS('mask-image', 'none')
})
