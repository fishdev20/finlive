/**
 * Task benchmark (opt-in: `pnpm bench:tasks`): seven questions, each answered
 * four ways from the same deterministic fixtures, and each answer checked.
 *
 * - direct:   the providers' own feeds (fixture server). The code below that
 *             reads them shares nothing with FinLive's adapters, and its
 *             answer is the reference the other three are compared with.
 * - markdown / json: one negotiated request to a FinLive page.
 * - browser:  the page itself; the answer is read from the rendered DOM.
 *
 * Reported per path: requests, decoded bytes, gzip bytes (computed here with
 * zlib level 6: the local servers do not compress), median latency of
 * RUNS runs on this machine with a warm Worker cache, records in the answer,
 * whether the answer is correct, and an ESTIMATED token count (characters / 4,
 * not a tokenizer; null for protobuf and for the browser). Map tiles are mocked
 * and excluded. Only correctness is asserted.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { gzipSync } from 'node:zlib'
import type { APIRequestContext, Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'

const { transit_realtime: rt } = createRequire(import.meta.url)('gtfs-realtime-bindings')
const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const hslMeta = read('../tests/fixtures/hsl/meta.json') as { duplicate: { hsl: string } }
const index = read('../worker/providers/hsl/static-index.json') as { routes: [string, string, string, number][] }
const routeOf = new Map(index.routes.map((r) => [r[0], r]))
const modeOf = (type: number | undefined) => (type === undefined ? 'unknown' : type === 0 || type === 900 ? 'tram' : type === 1 ? 'metro' : type === 109 || type === 2 ? 'train' : type === 4 ? 'ferry' : 'bus')

const PROVIDER = 'http://127.0.0.1:4599'
const PARTIAL = 'http://localhost:4175'
const RUNS = 5
const STOP = '1113131'
const ROUTE = '31M1'
const CENTRE = { lat: 60.1719, lon: 24.9414, radius: 2000 }

/** Everything a path downloaded. */
interface Cost {
  requests: number
  bytes: number
  gzip: number
  ms: number
  tokens: number | null
}
type Answer = string[]

// ---- the providers, read without FinLive -------------------------------------------------------

interface Feeds {
  vehicles: Entity[]
  trips: Entity[]
  alerts: Entity[]
  locations: { trainNumber: number; departureDate: string; location: { coordinates: [number, number] } }[]
  trains: { trainNumber: number; departureDate: string; trainType: string; commuterLineID?: string; timeTableRows: { scheduledTime: string; actualTime?: string; unknownDelay?: boolean }[] }[]
}
// Decoded protobuf: plain objects whose shape is the GTFS Realtime specification.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Entity = any
const FEED = {
  vehicles: '/realtime/vehicle-positions/v2/hsl',
  trips: '/realtime/trip-updates/v2/hsl',
  alerts: '/realtime/service-alerts/v2/hsl',
  locations: '/api/v1/train-locations/latest',
  trains: '/api/v1/live-trains',
} as const

const decode = (b: Buffer) => (rt.FeedMessage.toObject(rt.FeedMessage.decode(b), { longs: Number, enums: String, defaults: false }).entity ?? []) as Entity[]
const parseFeed = (k: keyof Feeds, body: Buffer) => (FEED[k].startsWith('/realtime') ? decode(body) : JSON.parse(body.toString()))

const metres = (aLat: number, aLon: number, bLat: number, bLon: number) => {
  const r = Math.PI / 180
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2
  return 2 * 6_371_008.8 * Math.asin(Math.sqrt(h))
}
const trainName = (t: Feeds['trains'][number]) => `Train ${t.commuterLineID || t.trainType} ${t.trainNumber}`
const hslName = (v: Entity) => {
  const route = routeOf.get(v.trip?.routeId)
  return route ? `${modeOf(route[3]).replace(/^./, (c) => c.toUpperCase())} ${route[1]}` : `Vehicle ${v.vehicle.id}`
}
/** HSL vehicles with an id, without the commuter train the fixtures duplicate on purpose. */
const hslVehicles = (f: Pick<Feeds, 'vehicles'>) => f.vehicles.map((e) => e.vehicle).filter((v) => v?.vehicle?.id && v.vehicle.id !== hslMeta.duplicate.hsl)
/**
 * Rail positions that belong to a train in the timetable feed. The fixtures hold
 * two that do not: a corrupt row, and train 999001, which no feed describes.
 * "Active vehicle" excludes both here, as FinLive does (it reports them as rejected).
 */
const railTrains = (f: Pick<Feeds, 'locations' | 'trains'>) => {
  const byId = new Map(f.trains.map((t) => [`${t.departureDate}/${t.trainNumber}`, t]))
  return f.locations.flatMap((l) => {
    const train = byId.get(`${l.departureDate}/${l.trainNumber}`)
    return train ? [{ train, lat: l.location.coordinates[1], lon: l.location.coordinates[0] }] : []
  })
}
const validPosition = (p: Entity) => p && Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180

// ---- tasks -------------------------------------------------------------------------------------

interface Task {
  name: string
  /** The question, as a person would ask it. */
  question: string
  path: string
  origin?: string
  feeds: (keyof Feeds)[]
  /** What the direct path needs besides these requests. */
  directNote?: string
  /** `failed` holds the feeds that did not answer 200. */
  direct: (f: Feeds, failed: (keyof Feeds)[]) => Answer
  // The parsed resource document; each task knows its shape.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json: (doc: any) => Answer
  markdown: (md: string) => Answer
  browser: (page: Page) => Promise<Answer>
}

/** Rows of the first Markdown table under a heading, as objects keyed by column. */
function mdTable(md: string, heading: RegExp): Record<string, string>[] {
  const lines = md.slice(md.search(heading)).split('\n')
  const start = lines.findIndex((l) => l.startsWith('|'))
  if (start < 0) return []
  const cells = (l: string) => l.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim())
  const head = cells(lines[start]!)
  const rows: Record<string, string>[] = []
  for (let i = start + 2; lines[i]?.startsWith('|'); i++) rows.push(Object.fromEntries(cells(lines[i]!).map((c, j) => [head[j]!, c])))
  return rows
}
const unescape = (s: string) => s.replace(/\\(.)/g, '$1')
const listLabels = async (page: Page) => {
  const list = page.getByRole('list', { name: 'Vehicles' }).getByRole('button')
  await expect(page.getByTestId('vehicle-count')).toHaveText(/^\d+$/)
  return (await list.locator('span.font-medium').allTextContents()).sort()
}

const GTFS = 'also needs route names and modes from the static GTFS (hsl.zip, ~92 MB), not counted'

const TASKS: Task[] = [
  {
    name: 'Count active vehicles by mode',
    question: 'How many vehicles of each mode are active?',
    path: '/network',
    feeds: ['vehicles', 'locations', 'trains'],
    directNote: GTFS,
    direct: (f) => {
      const n = new Map<string, number>([['train', railTrains(f).length]])
      for (const v of hslVehicles(f)) {
        const m = modeOf(routeOf.get(v.trip?.routeId)?.[3])
        n.set(m, (n.get(m) ?? 0) + 1)
      }
      return [...n].map(([m, c]) => `${m} ${c}`).sort()
    },
    json: (d) => d.data.transit.byMode.map((m: { mode: string | null; count: number }) => `${m.mode ?? 'unknown'} ${m.count}`).sort(),
    markdown: (md) => mdTable(md, /^## All modes/m).map((r) => `${r.Mode} ${r.Vehicles}`).sort(),
    browser: async (page) => {
      const rows = page.getByRole('region', { name: 'All modes' }).getByRole('listitem')
      await expect(rows.first()).toBeVisible()
      const singular: Record<string, string> = { Trains: 'train', Buses: 'bus', Trams: 'tram', Metro: 'metro', Ferries: 'ferry', Unknown: 'unknown' }
      const cells = await rows.evaluateAll((items) => items.map((li) => [li.firstElementChild!.textContent!.trim(), li.lastElementChild!.textContent!.trim()]))
      return cells.map(([mode, count]) => `${singular[mode!] ?? mode} ${count}`).sort()
    },
  },
  {
    name: 'Find delayed trains and buses',
    question: 'Which trains and buses are at least 3 minutes late?',
    path: '/transport?mode=train,bus&minDelay=180',
    feeds: ['vehicles', 'locations', 'trains'],
    directNote: 'HSL publishes no delays, so no bus can be found late by any path',
    direct: (f) => {
      return railTrains(f)
        .map((r) => r.train)
        .filter((t) => {
          const last = t.timeTableRows.filter((r) => r.actualTime).at(-1)
          return last && !last.unknownDelay && Date.parse(last.actualTime!) - Date.parse(last.scheduledTime) >= 180_000
        })
        .map(trainName)
        .sort()
    },
    json: (d) => d.data.map((v: { label: string }) => v.label).sort(),
    markdown: (md) => mdTable(md, /^## Vehicles/m).map((r) => r.Vehicle!).sort(),
    browser: listLabels,
  },
  {
    name: 'Find vehicles within a radius',
    question: 'Which vehicles are within 2 km of Helsinki Central station?',
    path: `/transport?lat=${CENTRE.lat}&lon=${CENTRE.lon}&radius=${CENTRE.radius}`,
    feeds: ['vehicles', 'locations', 'trains'],
    directNote: GTFS,
    direct: (f) => {
      const near = (lat: number, lon: number) => metres(CENTRE.lat, CENTRE.lon, lat, lon) <= CENTRE.radius
      return [
        ...hslVehicles(f).filter((v) => validPosition(v.position) && near(v.position.latitude, v.position.longitude)).map(hslName),
        ...railTrains(f).filter((r) => near(r.lat, r.lon)).map((r) => trainName(r.train)),
      ].sort()
    },
    json: (d) => d.data.map((v: { label: string }) => v.label).sort(),
    markdown: (md) => mdTable(md, /^## Vehicles/m).map((r) => r.Vehicle!).sort(),
    browser: listLabels,
  },
  {
    name: 'Find upcoming departures',
    question: 'Which lines leave Sörnäinen (M) next, in order?',
    path: `/stops/hsl%3A${STOP}`,
    feeds: ['trips'],
    directNote: GTFS,
    direct: (f) => {
      const now = Date.now() / 1000
      return f.trips
        .flatMap((e) => (e.tripUpdate?.stopTimeUpdate ?? []).filter((s: Entity) => s.stopId === STOP && s.departure?.time).map((s: Entity) => ({ route: e.tripUpdate.trip.routeId as string, at: s.departure.time as number })))
        .filter((d) => d.at >= now - 60)
        .sort((a, b) => a.at - b.at || a.route.localeCompare(b.route))
        .slice(0, 20)
        .map((d) => routeOf.get(d.route)![1])
    },
    json: (d) => d.data.departures.map((x: { routeName: string }) => x.routeName),
    markdown: (md) => mdTable(md, /^## Departures/m).map((r) => r.Route!),
    browser: async (page) => {
      const routes = page.locator('tbody tr td:nth-child(2)')
      await expect(routes.first()).toBeVisible()
      return (await routes.allInnerTexts()).map((t) => t.trim())
    },
  },
  {
    name: 'Retrieve route information',
    question: 'Which stops does metro M1 serve towards Vuosaari?',
    path: `/routes/hsl%3A${ROUTE}`,
    feeds: [],
    directNote: 'only in the static GTFS (hsl.zip, ~92 MB): no request to count. Reference: the pattern extracted from it',
    direct: () => {
      const stops = new Map((read('../worker/providers/hsl/static-index.json').stops as [string, string, string][]).map((s) => [s[0], s[2]]))
      const patterns = read(`../public/data/hsl/routes/${ROUTE}.json`).patterns as { headsign: string; stops: string[] }[]
      return patterns.find((p) => p.headsign === 'Vuosaari')!.stops.map((s) => stops.get(s)!)
    },
    json: (d) => d.data.patterns.find((p: { headsign: string }) => p.headsign === 'Vuosaari').stops.map((s: { name: string }) => s.name),
    markdown: (md) => mdTable(md, /^## Pattern .* to Vuosaari/m).map((r) => unescape(r.Stop!)),
    browser: async (page) => {
      await page.getByRole('button', { name: '→ Vuosaari' }).first().click()
      const stops = page.locator('ol li a')
      await expect(stops.first()).toBeVisible()
      return stops.allInnerTexts()
    },
  },
  {
    name: 'Identify active disruptions',
    question: 'Which service alerts are active now?',
    path: '/disruptions',
    feeds: ['alerts'],
    direct: (f) => {
      const now = Date.now() / 1000
      return f.alerts
        .map((e) => e.alert)
        .filter((a) => a && (!a.activePeriod?.length || a.activePeriod.some((p: Entity) => (!p.start || p.start <= now) && (!p.end || now < p.end))))
        .map((a) => {
          const t = a.headerText?.translation ?? []
          return String((t.find((x: Entity) => x.language === 'en') ?? t.find((x: Entity) => x.language === 'fi') ?? t[0])?.text)
        })
        .sort()
    },
    json: (d) => d.data.map((a: { header: string }) => a.header).sort(),
    markdown: (md) => [...md.matchAll(/^### (.*)$/gm)].map((m) => unescape(m[1]!)).sort(),
    browser: async (page) => {
      const headers = page.locator('#main li h3')
      await expect(headers.first()).toBeVisible()
      return (await headers.allTextContents()).sort()
    },
  },
  {
    name: 'Detect partially unavailable data',
    question: 'Is any data missing, and whose?',
    path: '/transport',
    origin: PARTIAL,
    feeds: ['vehicles', 'trips', 'locations', 'trains'],
    directNote: 'the client has to notice the failed requests itself',
    direct: (_, failed) => [...new Set(failed.map((k) => (FEED[k].startsWith('/realtime') ? 'HSL' : 'Digitraffic')))],
    json: (d) => [...new Set<string>(d.freshness.sources.filter((s: { state: string }) => s.state === 'error').map((s: { id: string }) => (s.id.startsWith('hsl.') ? 'HSL' : 'Digitraffic')))],
    markdown: (md) => [...new Set([...md.matchAll(/Warning:\*\* (HSL|Digitraffic)[^\n]*unavailable/g)].map((m) => m[1]!))],
    browser: async (page) => {
      const warning = page.getByText(/(HSL|Digitraffic)[^.]* is unavailable/).first()
      await expect(warning).toBeVisible({ timeout: 20_000 })
      return [/(HSL|Digitraffic)/.exec(await warning.innerText())![1]!]
    },
  },
]

const gz = (b: Buffer) => gzipSync(b, { level: 6 }).length
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!

/** Runs one way of answering RUNS times; sizes come from the last run. */
async function repeat(once: () => Promise<{ bodies: Buffer[]; tokens: number | null; answer: Answer }>): Promise<Cost & { answer: Answer }> {
  const times: number[] = []
  let last!: Awaited<ReturnType<typeof once>>
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now()
    last = await once()
    times.push(performance.now() - t0)
  }
  return {
    requests: last.bodies.length,
    bytes: last.bodies.reduce((s, b) => s + b.length, 0),
    gzip: last.bodies.reduce((s, b) => s + gz(b), 0),
    ms: Math.round(median(times) * 10) / 10,
    tokens: last.tokens,
    answer: last.answer,
  }
}

async function direct(task: Task, request: APIRequestContext) {
  const down = task.origin === PARTIAL
  return repeat(async () => {
    const feeds = {} as Feeds
    const failed: (keyof Feeds)[] = []
    const bodies = await Promise.all(
      task.feeds.map(async (k) => {
        const failing = down && FEED[k].startsWith('/realtime')
        const res = await request.get(PROVIDER + (failing ? '/down' : '') + FEED[k])
        expect(res.status()).toBe(failing ? 503 : 200)
        const body = await res.body()
        if (failing) failed.push(k)
        else feeds[k] = parseFeed(k, body)
        return body
      }),
    )
    const text = task.feeds.length > 0 && task.feeds.every((k) => !FEED[k].startsWith('/realtime'))
    return { bodies, tokens: text ? Math.round(bodies.reduce((s, b) => s + b.toString().length, 0) / 4) : null, answer: task.direct(feeds, failed) }
  })
}

const negotiated = (task: Task, origin: string, request: APIRequestContext, accept: string, answer: (text: string) => Answer) =>
  repeat(async () => {
    const res = await request.get(origin + task.path, { headers: { Accept: accept } })
    expect(res.status()).toBe(200)
    const body = await res.body()
    const text = body.toString()
    return { bodies: [body], tokens: Math.round(text.length / 4), answer: answer(text) }
  })

const results: object[] = []

for (const task of TASKS) {
  test(`@bench task: ${task.name}`, async ({ browser, request, baseURL }) => {
    test.setTimeout(180_000)
    const origin = task.origin ?? baseURL!
    // Warm the Worker's snapshots, so every path is timed against the same cached state.
    await request.get(origin + task.path, { headers: { Accept: 'application/json' } })

    const reference = await direct(task, request)
    const json = await negotiated(task, origin, request, 'application/json', (t) => task.json(JSON.parse(t)))
    const markdown = await negotiated(task, origin, request, 'text/markdown', task.markdown)
    const human = await repeat(async () => {
      // A new context each time: a first visit, nothing cached.
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      const page = await context.newPage()
      await page.route('https://tiles.openfreemap.org/**', (r) => (r.request().url().includes('/styles/') ? r.fulfill({ json: { version: 8, sources: {}, layers: [] } }) : r.fulfill({ status: 200, body: '' })))
      const bodies: Promise<Buffer>[] = []
      page.on('response', (r) => {
        if (r.url().startsWith(origin)) bodies.push(r.body().catch(() => Buffer.alloc(0)))
      })
      await page.goto(origin + task.path)
      const answer = await task.browser(page)
      const done = await Promise.all(bodies)
      await context.close()
      return { bodies: done, tokens: null, answer }
    })

    const row = (c: Cost & { answer: Answer }) => ({ requests: c.requests, bytes: c.bytes, gzip: c.gzip, ms: c.ms, tokens: c.tokens, records: c.answer.length, correct: JSON.stringify(c.answer) === JSON.stringify(reference.answer) })
    // A reference read from the project's own extract costs no request: nothing to measure.
    const measured = task.feeds.length ? row(reference) : null
    const result = { task: task.name, question: task.question, path: task.path, directNote: task.directNote ?? null, browser: row(human), direct: measured, markdown: row(markdown), json: row(json) }
    results.push(result)
    console.log('TASK ' + JSON.stringify(result))
    expect(reference.answer.length, 'the reference answer must not be empty').toBeGreaterThan(0)
    expect(json.answer, 'JSON').toEqual(reference.answer)
    expect(markdown.answer, 'Markdown').toEqual(reference.answer)
    expect(human.answer, 'browser').toEqual(reference.answer)
  })
}

test.afterAll(() => {
  if (!results.length) return
  mkdirSync(new URL('../test-results/', import.meta.url), { recursive: true })
  writeFileSync(new URL('../test-results/benchmark-tasks.json', import.meta.url), JSON.stringify(results, null, 2))
})
