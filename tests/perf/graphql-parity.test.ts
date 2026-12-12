/// <reference types="node" />
/**
 * Opt-in live parity check (`pnpm bench:ingest` after `node scripts/fetch-snapshots.mjs`):
 * summaries built from the reduced GraphQL timetables must equal those built from
 * full REST timetables, for every train in both snapshots. A difference is only
 * accepted when the GraphQL snapshot has newer progress for that train (the two
 * snapshots are fetched together but the REST feed lags by seconds to minutes).
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DtTrain, parseList } from '../../worker/providers/digitraffic/schemas'
import { summarizeTrain } from '../../worker/providers/digitraffic/adapter'
import { fromGraphQLVehicles } from '../../worker/providers/digitraffic/graphql'

const dir = process.env.PERF_SNAPSHOTS ?? '.snapshots'
const ready = process.env.PERF === '1' && existsSync(`${dir}/live-trains.json`) && existsSync(`${dir}/vehicles-graphql.json`)

describe.skipIf(!ready)('GraphQL vs REST summaries on live snapshots', () => {
  it('agree for every train unless GraphQL is further along', () => {
    const names = () => null
    const rest = new Map(parseList(DtTrain, JSON.parse(readFileSync(`${dir}/live-trains.json`, 'utf8'))).items.map((t) => [`${t.departureDate}:${t.trainNumber}`, t]))
    const g = fromGraphQLVehicles(JSON.parse(readFileSync(`${dir}/vehicles-graphql.json`, 'utf8')))
    const fields = ['origin', 'destination', 'nextStation', 'delaySeconds', 'status', 'trainType', 'trainCategory', 'operator', 'commuterLine', 'cancelled'] as const
    let compared = 0
    let fresher = 0
    const unexplained: unknown[] = []
    for (const t of g.trains) {
      const r = rest.get(`${t.departureDate}:${t.trainNumber}`)
      if (!r) continue
      compared++
      const a = summarizeTrain(t, names)
      const b = summarizeTrain(r, names)
      const bad = fields.filter((f) => JSON.stringify(a[f]) !== JSON.stringify(b[f]))
      if (!bad.length) continue
      const ga = t.timeTableRows.filter((x) => x.actualTime).at(-1)
      const ra = r.timeTableRows.filter((x) => x.actualTime).at(-1)
      const ahead = ga && (!ra || Date.parse(ga.scheduledTime) > Date.parse(ra.scheduledTime) || (ga.scheduledTime === ra.scheduledTime && ga.actualTime !== ra.actualTime))
      if (ahead) fresher++
      else unexplained.push({ train: a.id, fields: bad, graphql: bad.map((f) => a[f]), rest: bad.map((f) => b[f]) })
    }
    console.log(JSON.stringify({ graphqlTrains: g.trains.length, compared, differByNewerGraphqlProgress: fresher, unexplained }, null, 1))
    expect(compared).toBeGreaterThan(0)
    expect(unexplained).toEqual([])
  })
})
