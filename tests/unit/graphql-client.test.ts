import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createGraphQLClient } from '../../worker/providers/digitransit/client'
import { fetchStopDepartures } from '../../worker/providers/digitransit/departures'
import { UpstreamError, type UpstreamEvent } from '../../worker/providers/http'
import { digitransitFixture } from '../hsl-fixtures'

function setup(responses: Array<Response | (() => Response)>) {
  const calls: Array<{ url: string; init: RequestInit }> = []
  const events: UpstreamEvent[] = []
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const next = responses.shift()
    if (!next) throw new Error('no more responses')
    return typeof next === 'function' ? next() : next
  }) as unknown as typeof globalThis.fetch
  const client = createGraphQLClient({
    url: 'https://api.test/graphql',
    provider: 'Digitransit',
    headers: { 'digitransit-subscription-key': 'secret-key' },
    fetch,
    sleep: async () => {},
    maxRetries: 2,
    observe: (e) => events.push(e),
  })
  return { client, calls, events }
}

const Schema = z.object({ hello: z.string() })

describe('GraphQL client', () => {
  it('sends the query, variables and key header, and validates the data', async () => {
    const { client, calls, events } = setup([Response.json({ data: { hello: 'world' } })])
    const r = await client.query('query Q($x: Int!) { hello }', { x: 1 }, Schema)
    expect(r).toEqual({ data: { hello: 'world' }, partial: false, errors: [] })
    const body = JSON.parse(String(calls[0]!.init.body))
    expect(body.variables).toEqual({ x: 1 })
    expect((calls[0]!.init.headers as Record<string, string>)['digitransit-subscription-key']).toBe('secret-key')
    // The key never reaches the request log.
    expect(JSON.stringify(events)).not.toContain('secret-key')
  })

  it('GraphQL errors without data fail as kind graphql, not retried', async () => {
    const { client, calls } = setup([Response.json({ errors: [{ message: 'Validation error: field x' }] })])
    const e = await client.query('{ x }', {}, Schema).catch((err) => err)
    expect(e).toBeInstanceOf(UpstreamError)
    expect(e.kind).toBe('graphql')
    expect(e.message).toContain('Validation error')
    expect(calls).toHaveLength(1)
  })

  it('returns partial data with the error messages', async () => {
    const { client } = setup([Response.json({ data: { hello: 'w' }, errors: [{ message: 'timeout in one field' }] })])
    const r = await client.query('{ hello }', {}, Schema)
    expect(r.partial).toBe(true)
    expect(r.errors).toEqual(['timeout in one field'])
  })

  it('a missing or invalid key (401/403) is permanent: no retry', async () => {
    const { client, calls } = setup([new Response('denied', { status: 401 })])
    const e = await client.query('{ x }', {}, Schema).catch((err) => err)
    expect(e.kind).toBe('http')
    expect(e.status).toBe(401)
    expect(calls).toHaveLength(1)
  })

  it('retries 429 after Retry-After, within the bounded attempts', async () => {
    const { client, calls } = setup([
      new Response('', { status: 429, headers: { 'Retry-After': '1' } }),
      Response.json({ data: { hello: 'again' } }),
    ])
    expect((await client.query('{ hello }', {}, Schema)).data.hello).toBe('again')
    expect(calls).toHaveLength(2)
  })

  it('gives up after maxRetries on repeated 503', async () => {
    const { client, calls } = setup([new Response('', { status: 503 }), new Response('', { status: 503 }), new Response('', { status: 503 })])
    const e = await client.query('{ x }', {}, Schema).catch((err) => err)
    expect(e.status).toBe(503)
    expect(calls).toHaveLength(3)
  })

  it('data that does not match the schema is an invalid response', async () => {
    const { client } = setup([Response.json({ data: { hello: 42 } })])
    const e = await client.query('{ hello }', {}, Schema).catch((err) => err)
    expect(e.kind).toBe('invalid_response')
  })
})

describe('Digitransit stop departures', () => {
  const stop = { id: 'hsl:1113131', code: 'H0001', name: 'Pasilan asema' }

  it('maps scheduled and realtime times, delay, modes and cancellations; drops malformed records', async () => {
    const { client } = setup([Response.json(digitransitFixture('stop-departures.json'))])
    const r = await fetchStopDepartures(client, '1113131', 10, stop)
    expect(r.found).toBe(true)
    expect(r.rejected).toBe(1)
    expect(r.departures.map((d) => [d.routeName, d.mode, d.delaySeconds, d.realtime, d.cancelled])).toEqual([
      ['77', 'bus', 120, true, false],
      ['1', 'tram', null, false, false], // scheduled only: delay unknown, not 0
      ['R', 'train', -30, true, false],
      ['77', 'bus', null, false, true],
    ])
    const first = r.departures[0]!
    expect(Date.parse(first.estimatedAt!) - Date.parse(first.scheduledAt!)).toBe(120_000)
    expect(first.routeId).toBe('hsl:1077')
    expect(first.source).toBe('digitransit')
  })

  it('reports partial responses', async () => {
    const { client } = setup([Response.json(digitransitFixture('stop-departures-partial.json'))])
    const r = await fetchStopDepartures(client, '1113131', 10, stop)
    expect(r.partial).toBe(true)
    expect(r.errors[0]).toContain('timeout')
    expect(r.departures.length).toBe(4)
  })

  it('an unknown stop is not found, not an error', async () => {
    const { client } = setup([Response.json({ data: { stop: null } })])
    expect((await fetchStopDepartures(client, 'nope', 10, stop)).found).toBe(false)
  })
})
