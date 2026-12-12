/// <reference types="node" />
/**
 * Opt-in ingest benchmark (`pnpm bench:ingest`, after `node scripts/fetch-snapshots.mjs`).
 *
 * Runs the Worker's real code on saved live snapshots and prints wall time,
 * process CPU time and heap delta (median of RUNS):
 *  - per stage: JSON.parse, Zod validation, summaries, for REST /live-trains and the GraphQL query
 *  - per request: the Hono app answering /api/trains and /transport/trains (Markdown)
 *    with the upstream served from the snapshots, cold (empty cache) and warm
 *
 * These are local Node measurements on this machine. They are NOT Cloudflare
 * Worker CPU metrics, which can only be read from a deployed Worker.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, it } from 'vitest'
import { DtTrain, parseList } from '../../worker/providers/digitraffic/schemas'
import { summarizeTrain } from '../../worker/providers/digitraffic/adapter'
import { fromGraphQLVehicles } from '../../worker/providers/digitraffic/graphql'
import { createApp } from '../../worker/app'
import { MemoryCacheStore } from '../../worker/cache/cache'
import { fixture } from '../helpers'

const dir = process.env.PERF_SNAPSHOTS ?? '.snapshots'
// Never part of the normal suite: results depend on the machine and on live data.
const ready = process.env.PERF === '1' && existsSync(`${dir}/live-trains.json`) && existsSync(`${dir}/vehicles-graphql.json`)
const RUNS = 7

type Sample = { wallMs: number; cpuMs: number; heapMb: number }
const median = (xs: number[]) => +[...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!.toFixed(1)
const summary = (s: Sample[]) => ({ wallMs: median(s.map((x) => x.wallMs)), cpuMs: median(s.map((x) => x.cpuMs)), heapMb: median(s.map((x) => x.heapMb)) })

async function measure<T>(fn: () => T | Promise<T>, setup?: () => void | Promise<void>) {
  const samples: Sample[] = []
  let out!: T
  for (let i = 0; i < RUNS; i++) {
    await setup?.()
    const heap0 = process.memoryUsage().heapUsed
    const cpu0 = process.cpuUsage()
    const t0 = performance.now()
    out = await fn()
    const wallMs = performance.now() - t0
    const cpu = process.cpuUsage(cpu0)
    samples.push({ wallMs, cpuMs: (cpu.user + cpu.system) / 1000, heapMb: (process.memoryUsage().heapUsed - heap0) / 2 ** 20 })
  }
  return { out, ...summary(samples) }
}

describe.skipIf(!ready)('ingest and request cost on saved live snapshots', () => {
  it('measures stages and whole requests', { timeout: 120_000 }, async () => {
    const names = () => null
    const restText = readFileSync(`${dir}/live-trains.json`, 'utf8')
    const gqlText = readFileSync(`${dir}/vehicles-graphql.json`, 'utf8')
    const locText = readFileSync(`${dir}/train-locations.json`, 'utf8')
    const stations = JSON.stringify(fixture('stations.json'))

    const parse = await measure(() => JSON.parse(restText) as unknown[])
    const validate = await measure(() => parseList(DtTrain, parse.out))
    const summarise = await measure(() => validate.out.items.map((t) => summarizeTrain(t, names)))
    const gParse = await measure(() => JSON.parse(gqlText) as unknown)
    const gMap = await measure(() => fromGraphQLVehicles(gParse.out))
    const gSum = await measure(() => gMap.out.trains.map((t) => summarizeTrain(t, names)))
    const strip = <T extends { out: unknown }>({ out: _o, ...rest }: T) => (void _o, rest)

    // Whole requests through the Hono app, upstream answered from the snapshots (no network).
    const upstream = (graphql: boolean) =>
      (async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
        const body = (text: string) => new Response(text, { headers: { 'Content-Type': 'application/json' } })
        if (url.pathname.includes('graphql')) return graphql ? body(gqlText) : new Response('', { status: 503 })
        if (url.pathname.endsWith('/live-trains')) return body(restText)
        if (url.pathname.endsWith('/train-locations/latest')) return body(locText)
        if (url.pathname.endsWith('/metadata/stations')) return body(stations)
        return body('[]')
      }) as typeof fetch
    const env = { DIGITRAFFIC_BASE_URL: 'https://rata.digitraffic.fi/api/v1', DIGITRAFFIC_USER: 'finlive/bench' }
    const appFor = (graphql: boolean) => createApp({ fetch: upstream(graphql), store: new MemoryCacheStore(), log: () => {} })
    const request = (app: ReturnType<typeof createApp>, path: string, accept = 'application/json') =>
      Promise.resolve(app.request(path, { headers: { Accept: accept } }, env)).then((r) => r.text())

    const requests: Record<string, unknown> = {}
    for (const graphql of [true, false]) {
      const label = graphql ? 'graphql' : 'rest-fallback'
      let app = appFor(graphql)
      // Station metadata (24 h TTL) is warmed first; only the vehicle snapshots start cold.
      const fresh = async () => {
        app = appFor(graphql)
        await request(app, '/api/stations?limit=1')
      }
      requests[`${label} cold /api/trains?limit=500`] = strip(await measure(() => request(app, '/api/trains?limit=500'), fresh))
      await request(app, '/api/trains?limit=500')
      requests[`${label} warm /api/trains?limit=500`] = strip(await measure(() => request(app, '/api/trains?limit=500')))
      requests[`${label} warm /transport/trains (Markdown)`] = strip(await measure(() => request(app, '/transport/trains', 'text/markdown')))
    }

    const report = {
      note: `Local Node process CPU on this machine; not Cloudflare Worker CPU. Median of ${RUNS}.`,
      snapshots: existsSync(`${dir}/meta.json`) ? JSON.parse(readFileSync(`${dir}/meta.json`, 'utf8')) : null,
      rest: {
        trains: parse.out.length,
        rows: validate.out.items.reduce((s, t) => s + t.timeTableRows.length, 0),
        stages: { 'JSON.parse': strip(parse), 'zod parseList': strip(validate), summarizeTrain: strip(summarise) },
        totalCpuMs: +(parse.cpuMs + validate.cpuMs + summarise.cpuMs).toFixed(1),
      },
      graphql: {
        trains: gMap.out.trains.length,
        stages: { 'JSON.parse': strip(gParse), 'validate + map': strip(gMap), summarizeTrain: strip(gSum) },
        totalCpuMs: +(gParse.cpuMs + gMap.cpuMs + gSum.cpuMs).toFixed(1),
      },
      requests,
    }
    console.log(JSON.stringify(report, null, 2))
  })
})
