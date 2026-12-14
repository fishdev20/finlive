import { test, expect } from './fixtures.ts'

const YELLOW = 'rgb(255, 214, 65)'

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme })

    test('a link button is underlined, and fills with yellow under the pointer', async ({ page, isMobile }) => {
      test.skip(isMobile, 'no pointer to hover with')
      await page.goto('/design-system')
      const button = page.getByRole('button', { name: 'Learn more' })
      await expect(button).toHaveCSS('background-size', '100% 2px')
      await expect(button).toHaveCSS('background-image', /rgb\(255, 214, 65\).*rgb\(255, 214, 65\)/)
      await button.hover()
      await expect(button).toHaveCSS('background-size', '100% 100%')
      await expect(button).toHaveCSS('color', 'rgb(3, 3, 3)')
    })

    test('a primary button keeps its colours under the pointer and sinks', async ({ page, isMobile }) => {
      test.skip(isMobile, 'no pointer to hover with')
      await page.goto('/')
      const button = page.getByRole('link', { name: /Open live trains/i }).first()
      const fill = colorScheme === 'light' ? YELLOW : 'rgb(3, 3, 3)'
      await expect(button).toHaveCSS('background-color', fill)
      const box = (await button.boundingBox())!
      // Its top left corner, which the button moves away from: it must stay hovered there.
      await page.mouse.move(box.x + 1, box.y + 1)
      await expect(button).toHaveCSS('translate', '3px 3px')
      await page.waitForTimeout(300)
      await expect(button).toHaveCSS('translate', '3px 3px')
      await expect(button).toHaveCSS('background-color', fill)
      await page.mouse.down()
      await expect(button).toHaveCSS('translate', '4px 4px')
      await expect(button).toHaveCSS('background-color', fill)
    })

    test('flat buttons only change their background under the pointer', async ({ page, isMobile }) => {
      test.skip(isMobile, 'no pointer to hover with')
      await page.goto('/design-system')
      const region = page.getByRole('region', { name: 'Buttons', exact: true })
      const row = (variant: string) => region.locator(`div:has(> span:text-is("${variant}"))`).getByRole('button', { name: 'Button' })
      for (const variant of ['default', 'outline', 'subtle', 'destructive', 'ghost']) {
        const button = row(variant)
        await expect(button, variant).toBeVisible()
        await page.mouse.move(0, 0)
        // A string, because the test project has no DOM types.
        const look = () =>
          page.evaluate<{ fill: string; rest: string[] }>(`(() => {
            const row = [...document.querySelectorAll('#buttons span.label')].find((s) => s.textContent === '${variant}').parentElement
            const s = getComputedStyle(row.querySelector('button'))
            return { fill: s.backgroundColor, rest: [s.color, s.borderTopColor, s.boxShadow, s.translate] }
          })()`)
        const before = await look()
        expect(before.rest.slice(2), variant).toEqual(['none', 'none'])
        await button.hover()
        await expect(button, variant).not.toHaveCSS('background-color', before.fill)
        await page.mouse.down()
        expect((await look()).rest, variant).toEqual(before.rest)
        await page.mouse.up()
      }
    })

    test('a selected button stays selected under the pointer', async ({ page, isMobile }) => {
      test.skip(isMobile, 'no pointer to hover with')
      await page.goto('/design-system')
      const current = page.getByRole('region', { name: 'Buttons', exact: true }).getByRole('button', { name: 'Page 1' })
      await current.hover()
      await page.waitForTimeout(200)
      await expect(current).toHaveCSS('background-color', colorScheme === 'light' ? 'rgb(3, 3, 3)' : YELLOW)
    })

    test('each variant has the colours of its theme', async ({ page }) => {
      await page.goto('/design-system')
      const region = page.getByRole('region', { name: 'Buttons', exact: true })
      const BLACK = 'rgb(3, 3, 3)', WHITE = 'rgb(253, 253, 253)', GREY = 'rgb(219, 219, 221)'
      // name: [fill, text] in light mode, then in dark mode
      const looks: Record<string, [string, string][]> = {
        'Contact us': [[YELLOW, BLACK], [BLACK, YELLOW]],
        'View docs': [[WHITE, BLACK], [GREY, BLACK]],
        'Apply (3)': [[BLACK, WHITE], [WHITE, BLACK]],
        Clear: [[WHITE, BLACK], [BLACK, WHITE]],
        'Previous page': [[WHITE, BLACK], ['rgb(29, 29, 32)', WHITE]],
        'Page 1': [[BLACK, WHITE], [YELLOW, BLACK]],
      }
      for (const [name, themes] of Object.entries(looks)) {
        const [fill, text] = themes[colorScheme === 'light' ? 0 : 1]!
        const button = region.getByRole('button', { name, exact: true })
        await expect(button, name).toHaveCSS('background-color', fill)
        await expect(button, name).toHaveCSS('color', text)
      }
    })
  })
}

test('form labels and fields line up when one of them has an error', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the fields are stacked on a phone')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/design-system')
  const forms = page.getByRole('region', { name: 'Forms' })
  const top = async (selector: string) => Math.round((await forms.locator(selector).boundingBox())!.y)
  await expect(forms.locator('#ds-error')).toBeVisible()
  for (const part of ['label[for=ds-X]', '#ds-X']) {
    const tops = await Promise.all(['input', 'filled', 'invalid', 'disabled'].map((id) => top(part.replace('X', id))))
    expect(new Set(tops).size, `${part}: ${tops.join(', ')}`).toBe(1)
  }
})
