/**
 * Loading states (docs/LOADING_STATES.md): skeletons only while there is no
 * data, the same positions before and after it arrives, words for screen
 * readers, and no motion when the visitor asks for none.
 */
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { test, expect, meta } from './fixtures.ts'

const id = encodeURIComponent
const TRAIN = `/transport/trains/${meta.detail.date}/${meta.detail.number}`
const STOP = `/stops/${id('hsl:1113131')}`
const ROUTE = `/routes/${id('hsl:31M1')}`
const VEHICLE = `/transport/vehicles/${id('hsl:90/1099')}`

/** Holds every API answer back until `release` is called. */
async function hold(page: Page, url: string | RegExp = '**/api/**') {
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  await page.route(url, async (route) => {
    await gate
    await route.fallback().catch(() => {})
  })
  return release
}

/** Skeletons that hold a place for data. The map has its own and is ready at its own time. */
const dataSkeletons = (page: Page) => page.locator('#main [data-slot=skeleton]:not([data-testid=map-skeleton] *)')
const announcer = (page: Page) => page.getByTestId('loading-announcer')

test.describe('positions do not move when data arrives', () => {
  // Words that are on the page both before and after, in reading order.
  const PAGES: [string, string[]][] = [
    [STOP, ['With realtime', 'Est.', 'Alerts']],
    ['tram', ['Heading', 'Stops of this trip']],
    [TRAIN, ['Current speed', 'Timetable', 'Arr. sched.']],
    ['/stations/HKI', ['Late departures', 'Arrivals', 'Track']],
    [ROUTE, ['Patterns', 'Active alerts']],
    ['/network', ['By provider', 'Positioned', 'Railway · Digitraffic', 'On time', 'By train type', 'Fastest now']],
    ['/', ['Avg delay', 'For people']],
  ]
  for (const width of [1280, 390])
  for (const [path, words] of PAGES) {
    test(`${path}, ${width} px`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 900 })
      // Any tram: a vehicle without the note that explains a merged train.
      const target = path === 'tram' ? `/transport/vehicles/${id(((await (await request.get('/api/vehicles?mode=tram&limit=1')).json()) as { data: { id: string }[] }).data[0]!.id)}` : path
      // "Partial data" notices cannot be foreseen, so they are the documented exception.
      await page.route('**/api/stops/**', async (route) => {
        const res = await route.fetch()
        await route.fulfill({ response: res, json: { ...((await res.json()) as object), warnings: [] } })
      })
      const release = await hold(page)
      const started = page.waitForRequest('**/api/**') // the page's own code runs, not its placeholder
      await page.goto(target)
      await started
      await expect(dataSkeletons(page).first()).toBeVisible()
      const places = async () => {
        const out: Record<string, number> = {}
        for (const w of words) out[w] = Math.round((await page.locator('#main').getByText(w, { exact: true }).first().boundingBox())!.y)
        return out
      }
      const before = await places()
      release()
      await expect(dataSkeletons(page)).toHaveCount(0)
      const after = await places()
      // On a phone two of these are below a list, whose length nobody knows in advance. "Est." is
      // below the notes the stop page has only without Digitransit, which is how the tests run.
      const fixed = width < 640 ? words.filter((w) => !['Fastest now', 'Alerts', 'Est.'].includes(w)) : words
      for (const w of fixed) expect(Math.abs(after[w]! - before[w]!), `${w} moved`).toBeLessThanOrEqual(2)
    })
  }

  for (const [path, list] of [['/transport', 'Vehicles'], ['/transport/trains', 'Trains']] as const) {
    test(`rows of ${path} are as high as their placeholders`, async ({ page }) => {
      const release = await hold(page)
      await page.goto(path)
      const placeholder = page.locator('[data-slot=vehicle-card-skeleton]')
      const before = [(await placeholder.nth(0).boundingBox())!, (await placeholder.nth(5).boundingBox())!]
      release()
      const row = page.getByRole('list', { name: list }).getByRole('button')
      await expect(row.first()).toBeVisible()
      const after = [(await row.nth(0).boundingBox())!, (await row.nth(5).boundingBox())!]
      expect(after[0]!.height).toBeCloseTo(before[0]!.height, 0)
      expect(after[1]!.y - after[0]!.y).toBeCloseTo(before[1]!.y - before[0]!.y, 0)
    })
  }
})

test.describe('data stays during updates', () => {
  test('a refresh never shows a skeleton', async ({ page }) => {
    await page.goto('/transport')
    const rows = page.getByRole('list', { name: 'Vehicles' }).getByRole('button')
    await expect(rows.first()).toBeVisible()
    const count = await rows.count()
    const release = await hold(page, '**/api/vehicles**')
    const request = page.waitForRequest('**/api/vehicles**')
    await page.getByRole('button', { name: 'Refresh now' }).click()
    await request
    await expect(rows).toHaveCount(count)
    await expect(dataSkeletons(page)).toHaveCount(0)
    release()
  })

  for (const [path, api, text] of [[STOP, '**/api/stops/**', 'With realtime'], [TRAIN, '**/api/trains/**', 'Timetable'], [ROUTE, '**/api/routes/**', 'Patterns'], [VEHICLE, '**/api/vehicles/**', 'Stops of this trip'], ['/stations/HKI', '**/api/stations/**', 'Late departures']] as const) {
    test(`${path} keeps its data when refreshing fails, then recovers`, async ({ page }) => {
      await page.clock.install()
      await page.goto(path)
      const title = page.getByRole('heading', { level: 1 })
      await expect(title).toBeVisible()
      const name = await title.textContent()
      await page.route(api, (route) => route.abort())
      // Past the poll interval and both retries.
      for (let i = 0; i < 12; i++) await page.clock.runFor(5000)
      await expect(page.locator('#main').getByText('Offline')).toBeVisible()
      await expect(title).toHaveText(name!)
      await expect(page.getByText(text, { exact: true }).first()).toBeVisible()
      await expect(dataSkeletons(page)).toHaveCount(0)
      await page.unroute(api)
      for (let i = 0; i < 8; i++) await page.clock.runFor(5000)
      await expect(page.locator('#main').getByText('Offline')).toHaveCount(0)
      await expect(title).toHaveText(name!)
    })
  }

  test('a vehicle that ends its trip is still reported as gone', async ({ page }) => {
    await page.clock.install()
    await page.goto(VEHICLE)
    await expect(page.getByText('Stops of this trip', { exact: true })).toBeVisible()
    await page.route('**/api/vehicles/**', (r) => r.fulfill({ status: 404, json: { error: { status: 404, code: 'NOT_FOUND', message: 'gone' } } }))
    for (let i = 0; i < 5; i++) await page.clock.runFor(5000)
    await expect(page.getByRole('heading', { name: 'Not reporting now' })).toBeVisible()
  })

  test('a first load that fails shows the error, not a skeleton', async ({ page }) => {
    await page.route('**/api/stops/**', (r) => r.fulfill({ status: 404, json: { error: { status: 404, code: 'NOT_FOUND', message: 'no' } } }))
    await page.goto(STOP)
    await expect(page.getByRole('heading', { name: 'Unknown stop' })).toBeVisible()
    await expect(dataSkeletons(page)).toHaveCount(0)
  })
})

test('a linked vehicle opens its panel at once, and the panel fills in place', async ({ page }) => {
  const release = await hold(page, '**/api/vehicles**')
  await page.goto(`/transport?selected=${id('digitraffic-rail:' + meta.detail.date + ':' + meta.detail.number)}`)
  const panel = page.getByTestId('vehicle-panel')
  await expect(panel.locator('[data-slot=skeleton]').first()).toBeVisible()
  await page.waitForTimeout(300) // the panel has slid in
  const before = (await panel.getByText('Next stop', { exact: true }).boundingBox())!
  await panel.evaluate((el) => el.setAttribute('data-same', 'yes'))
  release()
  await expect(panel.getByRole('heading', { level: 2 })).toBeVisible()
  await expect(panel).toHaveAttribute('data-same', 'yes')
  const after = (await panel.getByText('Next stop', { exact: true }).boundingBox())!
  console.log('panel', before.y, after.y)
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(4)
})

test('the panel of a linked vehicle can be closed while it loads', async ({ page }) => {
  await hold(page, '**/api/vehicles**')
  await page.goto('/transport?selected=hsl%3A1%2F1')
  await page.getByRole('button', { name: 'Close vehicle details' }).click()
  await expect(page.getByTestId('vehicle-panel')).toHaveCount(0)
})

test.describe('map', () => {
  const STYLES = 'https://tiles.openfreemap.org/styles/**'
  test('is covered until it is ready', async ({ page }) => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    await page.route(STYLES, async (route) => {
      await gate
      await route.fallback()
    })
    await page.goto('/transport')
    const cover = page.getByTestId('map-skeleton')
    await expect(cover).toHaveAttribute('data-state', 'loading')
    await expect(announcer(page)).toContainText('Loading map')
    release()
    await expect(cover).toHaveCount(0)
  })
  test('stays hatched, with words, when the basemap is unavailable', async ({ page }) => {
    await page.route(STYLES, (r) => r.abort())
    await page.goto('/transport')
    await expect(page.getByTestId('map-skeleton')).toHaveAttribute('data-state', 'failed')
    await expect(page.getByText(/Basemap unavailable/)).toBeVisible()
    await expect(page.getByRole('list', { name: 'Vehicles' }).getByRole('button').first()).toBeVisible()
  })
})

test('the inspector shows placeholders for one response and for the comparison', async ({ page }) => {
  await page.goto('/agent')
  await expect(page.getByTestId('response-meta')).toBeVisible()
  const release = await hold(page, (/\/transport\/trains$/))
  await page.getByRole('button', { name: 'Send request' }).click()
  const response = page.getByRole('region', { name: 'Response' })
  await expect(response.locator('[data-slot=skeleton]').first()).toBeVisible()
  await page.getByRole('checkbox', { name: 'Compare all three representations' }).click()
  await expect(announcer(page)).toContainText('Requesting three representations')
  release()
  await expect(page.getByTestId('comparison')).toBeVisible()
  await expect(response.locator('[data-slot=skeleton]')).toHaveCount(0)
})

test.describe('accessibility', () => {
  test('loading is announced once from a region that was already there', async ({ page }) => {
    await page.goto('/docs')
    await expect(announcer(page)).toBeAttached()
    await announcer(page).evaluate((el) => el.setAttribute('data-same', 'yes'))
    const release = await hold(page)
    await page.getByRole('link', { name: 'Network', exact: true }).first().click()
    await expect(announcer(page).getByText('Loading network statistics')).toHaveCount(1)
    await expect(announcer(page)).toHaveAttribute('data-same', 'yes')
    release()
    await expect(announcer(page)).toBeEmpty()
  })

  test('a quick load is not announced', async ({ page }) => {
    await page.clock.install()
    await hold(page)
    await page.goto('/network')
    await expect(dataSkeletons(page).first()).toBeVisible()
    await expect(announcer(page)).toBeEmpty()
    await page.clock.runFor(500)
    await expect(announcer(page)).toContainText('Loading network statistics')
  })

  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(colorScheme, () => {
      test.use({ colorScheme })
      for (const path of ['/transport?selected=hsl%3A1%2F1', '/network', STOP, ROUTE, VEHICLE, TRAIN, '/stations/HKI', '/routes']) {
        test(`axe while loading: ${path}`, async ({ page }) => {
          await hold(page)
          await page.goto(path)
          await expect(dataSkeletons(page).first()).toBeVisible()
          const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
          expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
        })
      }
    })
  }
})

test.describe('showcase', () => {
  const VARIANTS = ['default', 'scan', 'hatch', 'pixel', 'static']
  type Look = { radius: string; fill: string; motion: string; afterMotion: string; line: string }
  // A string, because the test project has no DOM types.
  const styles = (page: Page) =>
    page.evaluate<Record<string, Look>>(`(() => {
      const section = document.querySelector('section[aria-label="Loading skeletons"]')
      const read = (el) => {
        const own = getComputedStyle(el), after = getComputedStyle(el, '::after'), drawn = after.content !== 'none'
        return { radius: own.borderRadius, fill: own.backgroundColor, motion: own.animationName, afterMotion: drawn ? after.animationName : 'none', line: drawn ? after.backgroundImage : 'none' }
      }
      return Object.fromEntries(${JSON.stringify(VARIANTS)}.map((n) => [n, read(section.querySelector('[data-slot=skeleton][data-variant=' + n + ']'))]))
    })()`)

  for (const [colorScheme, fill] of [['light', 'rgb(232, 232, 234)'], ['dark', 'rgb(47, 47, 52)']] as const) {
    test.describe(colorScheme, () => {
      test.use({ colorScheme })
      test('variants use the tokens, are square, and move as specified', async ({ page }) => {
        await page.goto('/design-system')
        await expect(page.getByRole('region', { name: 'Loading skeletons' })).toBeVisible()
        const s = await styles(page)
        for (const v of VARIANTS) expect(s[v], v).toMatchObject({ radius: '0px', fill })
        expect(s.default!.motion).toBe('pulse')
        expect(s.scan!.afterMotion).toBe('scan')
        expect(s.scan!.line).toContain('rgb(255, 214, 65)')
        expect(s.pixel!.afterMotion).toBe('pixel')
        for (const v of ['hatch', 'static']) expect([s[v]!.motion, s[v]!.afterMotion]).toEqual(['none', 'none'])
      })
    })
  }

  test.describe('reduced motion', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } })
    test('every variant is still and no line is drawn', async ({ page }) => {
      await page.goto('/design-system')
      await expect(page.getByRole('region', { name: 'Loading skeletons' })).toBeVisible()
      const s = await styles(page)
      for (const v of VARIANTS) expect([s[v]!.motion, s[v]!.afterMotion], v).toEqual(['none', 'none'])
      expect(s.scan!.line).toBe('none')
    })
  })

  test('shows every composition', async ({ page }) => {
    await page.goto('/design-system')
    const section = page.getByRole('region', { name: 'Loading skeletons' })
    for (const title of ['Vehicle cards', 'Vehicle details drawer', 'Network statistics', 'Departure table', 'Route panel', 'Agent Inspector: one response', 'Map, loading'])
      await expect(section.getByRole('heading', { name: title })).toBeVisible()
    await expect(announcer(page)).toBeEmpty()
  })

  test('is reached from the menu, and the contents jump to each section', async ({ page }) => {
    await page.goto('/docs')
    await page.getByRole('button', { name: 'References' }).click()
    await page.getByRole('link', { name: 'Design system' }).click()
    await expect(page).toHaveURL(/\/design-system$/)
    const toc = page.getByRole('navigation', { name: 'Table of contents' })
    const current = toc.locator('[aria-current=location]')
    await expect(current).toHaveText('Color')
    // Opening a section shows its subsections; every link leads somewhere, and is marked after the jump.
    for (const [section, subs] of [['Forms', 0], ['Loading skeletons', 15], ['Color', 9]] as const) {
      await toc.getByRole('link', { name: section, exact: true }).click()
      await expect(current).toHaveText(section)
      await expect(toc.getByRole('link')).toHaveCount(15 + subs)
      for (const link of await toc.getByRole('link').all()) await expect(page.locator((await link.getAttribute('href'))!)).toHaveCount(1)
    }
    await toc.getByRole('link', { name: 'Loading skeletons' }).click()
    for (const name of ['Vehicle cards', 'Vehicle details drawer', 'Map, loading', 'Whole pages']) {
      await toc.getByRole('link', { name, exact: true }).click()
      await expect(current).toHaveText(name)
      await expect(current).toBeInViewport()
      await expect(page.getByRole('heading', { name, exact: true })).toBeInViewport()
    }
  })

  test('the table of contents follows the scroll', async ({ page }) => {
    await page.goto('/design-system')
    const toc = page.getByRole('navigation', { name: 'Table of contents' })
    await expect(toc).toBeVisible()
    await page.evaluate(`scrollTo(0, document.getElementById('buttons').getBoundingClientRect().top + scrollY + 40)`)
    await expect(toc.locator('[aria-current=location]')).toHaveText('Buttons')
  })

  test('a link to a section opens at that section', async ({ page }) => {
    await page.goto('/design-system#loading-skeletons')
    await expect(page.getByRole('region', { name: 'Loading skeletons' }).getByRole('heading', { name: 'Loading skeletons' })).toBeInViewport()
  })

  test('previews whole pages without announcing them', async ({ page }) => {
    await page.goto('/design-system')
    const preview = page.getByTestId('page-preview')
    for (const [name, text] of [['Vehicle', 'Stops of this trip'], ['Train', 'Timetable'], ['Station', 'Arrivals'], ['Stop', 'Departures'], ['Route', 'Service alerts'], ['Trains', 'Live trains'], ['Live map', 'Live transport']] as const) {
      await page.getByRole('group', { name: 'Page to preview' }).getByRole('button', { name, exact: true }).click()
      await expect(preview.getByText(text, { exact: true }).first()).toBeVisible()
    }
    await page.waitForTimeout(600) // longer than the announcer's delay
    await expect(announcer(page)).toBeEmpty()
  })
})
