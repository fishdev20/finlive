/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import gtfsRealtime from 'gtfs-realtime-bindings'

const rt = gtfsRealtime.transit_realtime
const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url).href)

export const hslFixture = (name: 'vehicle-positions.pb' | 'trip-updates.pb' | 'service-alerts.pb') =>
  new Uint8Array(readFileSync(here(`./fixtures/hsl/${name}`)))

export const hslMeta = JSON.parse(readFileSync(here('./fixtures/hsl/meta.json'), 'utf8')) as {
  baseTime: string
  busyStop: string
  vehicles: number
  trips: number
  alerts: number
  duplicate: { hsl: string; digitraffic: { date: string; number: number } }
  synthetic: Array<{ id: string; why: string }>
}

export const digitransitFixture = (name: 'stop-departures.json' | 'stop-departures-partial.json') =>
  JSON.parse(readFileSync(here(`./fixtures/digitransit/${name}`), 'utf8')) as Record<string, unknown>

/** Decodes a fixture feed into a plain object (for building variants in tests). */
export function decodeFeed(bytes: Uint8Array) {
  return rt.FeedMessage.toObject(rt.FeedMessage.decode(bytes), { longs: Number, enums: String, defaults: false }) as {
    header: Record<string, unknown>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- free-form protobuf object for test variants
    entity: Array<Record<string, any>>
  }
}

/** Encodes a plain FeedMessage object with the official bindings. */
export const encodeFeed = (obj: object) => rt.FeedMessage.encode(rt.FeedMessage.fromObject(obj)).finish()
