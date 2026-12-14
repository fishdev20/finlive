/**
 * GTFS Realtime decoding for HSL's three feeds.
 *
 * - Vehicle positions and service alerts are decoded with the official
 *   generated bindings (`gtfs-realtime-bindings`, protobufjs/minimal: no eval,
 *   runs on Workers). Fields are read from the decoded messages directly
 *   (no toObject, which doubles the CPU cost), and presence is tested with
 *   own properties: protobufjs puts proto2 defaults (bearing 0, speed 0) on
 *   the prototype, and a default must never be mistaken for a reading.
 * - Trip updates (~770 KB, ~23,000 stop time updates) are read with a lean
 *   reader on the same protobufjs wire Reader, using the field numbers of the
 *   official gtfs-realtime.proto. It extracts only what FinLive uses (each
 *   trip's descriptor and first/last stop; or the entries of requested stops)
 *   and skips the rest without decoding it. Full decoding measured 8–18 ms of
 *   CPU locally, the lean summary read 0.9–8 ms (cold includes JIT warm-up).
 *   tests/unit/hsl-gtfs-rt.test.ts checks it against the bindings on a real snapshot.
 *
 * Every record is validated; invalid records are dropped and counted, never fatal.
 */
import gtfsRealtime from 'gtfs-realtime-bindings'
import protobuf from 'protobufjs/minimal.js'
import { z } from 'zod'

const rt = gtfsRealtime.transit_realtime
const { Reader, util } = protobuf

export class FeedDecodeError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'FeedDecodeError'
  }
}

export interface FeedHeader {
  /** Provider's feed timestamp, epoch seconds; null when absent. */
  timestamp: number | null
  incrementality: 'FULL_DATASET' | 'DIFFERENTIAL' | null
}

export interface Parsed<T> {
  header: FeedHeader
  items: T[]
  rejected: number
}

// ---- helpers ---------------------------------------------------------------------------------

type Longish = number | { toNumber(): number } | null | undefined
const num = (v: Longish): number | null => (v === null || v === undefined ? null : typeof v === 'number' ? v : v.toNumber())
const has = (o: object | null | undefined, k: string): boolean => !!o && Object.prototype.hasOwnProperty.call(o, k)
const enumName = (e: Record<number, string>, v: number | null | undefined): string | null => (v === null || v === undefined ? null : (e[v] ?? null))

function header(h: { timestamp?: Longish; incrementality?: number | null } | null | undefined): FeedHeader {
  return {
    timestamp: h && has(h, 'timestamp') ? num(h.timestamp) : null,
    incrementality: h && has(h, 'incrementality') ? (h.incrementality === 1 ? 'DIFFERENTIAL' : 'FULL_DATASET') : null,
  }
}

function decodeFeed(bytes: Uint8Array) {
  try {
    return rt.FeedMessage.decode(bytes)
  } catch (cause) {
    throw new FeedDecodeError('Feed is not a valid GTFS Realtime message', { cause })
  }
}

const GtfsDate = z.string().regex(/^\d{8}$/)
const GtfsTime = z.string().regex(/^\d{1,2}:\d{2}:\d{2}$/)

// ---- vehicle positions -----------------------------------------------------------------------

/** One validated vehicle position, provider vocabulary, before normalization. */
export const RawVehiclePosition = z.object({
  entityId: z.string(),
  /** HSL: `{operator}/{vehicle}`. Required: without it the vehicle has no identity. */
  vehicleId: z.string().min(1),
  label: z.string().nullable(),
  tripId: z.string().nullable(),
  routeId: z.string().nullable(),
  directionId: z.number().int().nullable(),
  startDate: GtfsDate.nullable(),
  startTime: GtfsTime.nullable(),
  scheduleRelationship: z.string().nullable(),
  /** Null when absent or out of range. */
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  /** Degrees, as sent; null when absent. */
  bearing: z.number().nullable(),
  /** Metres per second, as sent; null when absent. */
  speed: z.number().nullable(),
  /** Epoch seconds; null when absent. */
  timestamp: z.number().int().nullable(),
  stopId: z.string().nullable(),
  currentStatus: z.string().nullable(),
  occupancy: z.string().nullable(),
})
export type RawVehiclePosition = z.infer<typeof RawVehiclePosition>

export function parseVehiclePositions(bytes: Uint8Array): Parsed<RawVehiclePosition> {
  const msg = decodeFeed(bytes)
  const items: RawVehiclePosition[] = []
  let rejected = 0
  for (const e of msg.entity ?? []) {
    const v = e.vehicle
    if (!v || e.isDeleted) {
      if (!v) rejected++
      continue
    }
    const trip = has(v, 'trip') ? v.trip : null
    const pos = has(v, 'position') ? v.position : null
    const desc = has(v, 'vehicle') ? v.vehicle : null
    const candidate = {
      entityId: e.id,
      vehicleId: desc && has(desc, 'id') ? desc.id : null,
      label: desc && has(desc, 'label') ? desc.label || null : null,
      tripId: trip && has(trip, 'tripId') ? trip.tripId || null : null,
      routeId: trip && has(trip, 'routeId') ? trip.routeId || null : null,
      directionId: trip && has(trip, 'directionId') ? trip.directionId : null,
      startDate: trip && has(trip, 'startDate') ? trip.startDate || null : null,
      startTime: trip && has(trip, 'startTime') ? trip.startTime || null : null,
      scheduleRelationship: trip && has(trip, 'scheduleRelationship') ? enumName(rt.TripDescriptor.ScheduleRelationship, trip.scheduleRelationship) : null,
      latitude: pos && has(pos, 'latitude') ? pos.latitude : null,
      longitude: pos && has(pos, 'longitude') ? pos.longitude : null,
      bearing: pos && has(pos, 'bearing') ? pos.bearing : null,
      speed: pos && has(pos, 'speed') ? pos.speed : null,
      timestamp: has(v, 'timestamp') ? num(v.timestamp as Longish) : null,
      stopId: has(v, 'stopId') ? v.stopId || null : null,
      currentStatus: has(v, 'currentStatus') ? enumName(rt.VehiclePosition.VehicleStopStatus, v.currentStatus) : null,
      occupancy: has(v, 'occupancyStatus') ? enumName(rt.VehiclePosition.OccupancyStatus, v.occupancyStatus) : null,
    }
    const r = RawVehiclePosition.safeParse(candidate)
    if (r.success) items.push(r.data)
    else rejected++
  }
  return { header: header(msg.header), items, rejected }
}

// ---- service alerts --------------------------------------------------------------------------

export const RawAlert = z.object({
  id: z.string().min(1),
  activePeriods: z.array(z.object({ start: z.number().nullable(), end: z.number().nullable() })),
  routes: z.array(z.string()),
  stops: z.array(z.string()),
  cause: z.string().nullable(),
  effect: z.string().nullable(),
  severity: z.string().nullable(),
  header: z.array(z.object({ text: z.string(), language: z.string().nullable() })),
  description: z.array(z.object({ text: z.string(), language: z.string().nullable() })),
  url: z.array(z.object({ text: z.string(), language: z.string().nullable() })),
})
export type RawAlert = z.infer<typeof RawAlert>

type Translated = { translation?: Array<{ text?: string | null; language?: string | null }> | null } | null | undefined
const translations = (t: Translated) =>
  (t?.translation ?? []).filter((x) => typeof x.text === 'string' && x.text !== '').map((x) => ({ text: x.text as string, language: x.language || null }))

export function parseServiceAlerts(bytes: Uint8Array): Parsed<RawAlert> {
  const msg = decodeFeed(bytes)
  const items: RawAlert[] = []
  let rejected = 0
  for (const e of msg.entity ?? []) {
    const a = e.alert
    if (!a || e.isDeleted) {
      if (!a) rejected++
      continue
    }
    const informed = a.informedEntity ?? []
    const candidate = {
      id: e.id,
      activePeriods: (a.activePeriod ?? []).map((p) => ({
        start: has(p, 'start') ? num(p.start as Longish) : null,
        end: has(p, 'end') ? num(p.end as Longish) : null,
      })),
      routes: [...new Set(informed.filter((i) => has(i, 'routeId') && i.routeId).map((i) => i.routeId as string))],
      stops: [...new Set(informed.filter((i) => has(i, 'stopId') && i.stopId).map((i) => i.stopId as string))],
      cause: has(a, 'cause') ? enumName(rt.Alert.Cause, a.cause) : null,
      effect: has(a, 'effect') ? enumName(rt.Alert.Effect, a.effect) : null,
      severity: has(a, 'severityLevel') ? enumName(rt.Alert.SeverityLevel, a.severityLevel) : null,
      header: translations(a.headerText),
      description: translations(a.descriptionText),
      url: translations(a.url),
    }
    const r = RawAlert.safeParse(candidate)
    if (r.success) items.push(r.data)
    else rejected++
  }
  return { header: header(msg.header), items, rejected }
}

// ---- trip updates (lean wire reader) ---------------------------------------------------------

// Field numbers from gtfs-realtime.proto.
const F = {
  FeedMessage: { header: 1, entity: 2 },
  FeedHeader: { incrementality: 2, timestamp: 3 },
  FeedEntity: { id: 1, isDeleted: 2, tripUpdate: 3 },
  TripUpdate: { trip: 1, stopTimeUpdate: 2, timestamp: 4 },
  TripDescriptor: { tripId: 1, startTime: 2, startDate: 3, scheduleRelationship: 4, routeId: 5, directionId: 6 },
  StopTimeUpdate: { stopSequence: 1, arrival: 2, departure: 3, stopId: 4, scheduleRelationship: 5 },
  StopTimeEvent: { delay: 1, time: 2 },
} as const
const LEN = 2 // wire type: length-delimited

export const RawTripDescriptor = z.object({
  tripId: z.string().nullable(),
  routeId: z.string().min(1),
  directionId: z.number().int().nullable(),
  startDate: GtfsDate,
  startTime: GtfsTime,
  scheduleRelationship: z.string().nullable(),
})
export type RawTripDescriptor = z.infer<typeof RawTripDescriptor>

export const RawTripSummary = RawTripDescriptor.extend({
  firstStopId: z.string().nullable(),
  lastStopId: z.string().nullable(),
  stopTimeUpdates: z.number().int(),
  timestamp: z.number().int().nullable(),
})
export type RawTripSummary = z.infer<typeof RawTripSummary>

export const RawStopTime = z.object({
  trip: RawTripDescriptor,
  stopId: z.string(),
  /** Epoch seconds, predicted (or actual); null when absent. */
  arrivalTime: z.number().int().nullable(),
  departureTime: z.number().int().nullable(),
  /** Seconds, when the provider sends a delay (HSL does not, as of 2026-12). */
  arrivalDelay: z.number().int().nullable(),
  departureDelay: z.number().int().nullable(),
  /** SCHEDULED, SKIPPED, NO_DATA, UNSCHEDULED. */
  scheduleRelationship: z.string().nullable(),
})
export type RawStopTime = z.infer<typeof RawStopTime>

const STU_REL = ['SCHEDULED', 'SKIPPED', 'NO_DATA', 'UNSCHEDULED'] as const
const tripRel = (v: number | null) => enumName(rt.TripDescriptor.ScheduleRelationship, v)

type R = InstanceType<typeof Reader>

function readHeader(r: R, end: number): FeedHeader {
  const h: FeedHeader = { timestamp: null, incrementality: null }
  while (r.pos < end) {
    const t = r.uint32()
    if (t >>> 3 === F.FeedHeader.timestamp) h.timestamp = num(r.uint64() as unknown as Longish)
    else if (t >>> 3 === F.FeedHeader.incrementality) h.incrementality = r.int32() === 1 ? 'DIFFERENTIAL' : 'FULL_DATASET'
    else r.skipType(t & 7)
  }
  return h
}

function readTrip(r: R, end: number) {
  const d = { tripId: null as string | null, routeId: null as string | null, directionId: null as number | null, startDate: null as string | null, startTime: null as string | null, rel: null as number | null }
  while (r.pos < end) {
    const t = r.uint32()
    switch (t >>> 3) {
      case F.TripDescriptor.tripId: d.tripId = r.string() || null; break
      case F.TripDescriptor.startTime: d.startTime = r.string() || null; break
      case F.TripDescriptor.startDate: d.startDate = r.string() || null; break
      case F.TripDescriptor.scheduleRelationship: d.rel = r.int32(); break
      case F.TripDescriptor.routeId: d.routeId = r.string() || null; break
      case F.TripDescriptor.directionId: d.directionId = r.uint32(); break
      default: r.skipType(t & 7)
    }
  }
  return { tripId: d.tripId, routeId: d.routeId, directionId: d.directionId, startDate: d.startDate, startTime: d.startTime, scheduleRelationship: tripRel(d.rel) }
}

/** Byte range of a StopTimeUpdate's stop_id, without decoding it; [-1, -1] when absent. */
function stopIdRange(r: R, end: number): [number, number] {
  let s = -1
  let e = -1
  while (r.pos < end) {
    const t = r.uint32()
    if (t >>> 3 === F.StopTimeUpdate.stopId && (t & 7) === LEN) {
      const len = r.uint32()
      s = r.pos
      e = s + len
      r.pos = e
    } else r.skipType(t & 7)
  }
  return [s, e]
}

function readEvent(r: R, end: number) {
  let time: number | null = null
  let delay: number | null = null
  while (r.pos < end) {
    const t = r.uint32()
    if (t >>> 3 === F.StopTimeEvent.time) time = num(r.int64() as unknown as Longish)
    else if (t >>> 3 === F.StopTimeEvent.delay) delay = r.int32()
    else r.skipType(t & 7)
  }
  return { time, delay }
}

/** Times, delays and relationship of one StopTimeUpdate (everything but its stop id). */
function readStopTimes(r: R, end: number): Omit<RawStopTime, 'trip' | 'stopId'> {
  let arr = { time: null as number | null, delay: null as number | null }
  let dep = { time: null as number | null, delay: null as number | null }
  let rel: number | null = null
  while (r.pos < end) {
    const t = r.uint32()
    switch (t >>> 3) {
      case F.StopTimeUpdate.arrival: arr = readEvent(r, r.uint32() + r.pos); break
      case F.StopTimeUpdate.departure: dep = readEvent(r, r.uint32() + r.pos); break
      case F.StopTimeUpdate.scheduleRelationship: rel = r.int32(); break
      default: r.skipType(t & 7)
    }
  }
  return { arrivalTime: arr.time, departureTime: dep.time, arrivalDelay: arr.delay, departureDelay: dep.delay, scheduleRelationship: rel === null ? null : (STU_REL[rel] ?? null) }
}

/** Calls `onTripUpdate(reader, end)` for every TripUpdate; returns the feed header. */
function walkTripUpdates(bytes: Uint8Array, onTripUpdate: (r: R, end: number) => void): FeedHeader {
  let h: FeedHeader = { timestamp: null, incrementality: null }
  try {
    const r = Reader.create(bytes)
    while (r.pos < r.len) {
      const tag = r.uint32()
      if (tag >>> 3 === F.FeedMessage.header && (tag & 7) === LEN) {
        const end = r.uint32() + r.pos
        h = readHeader(r, end)
        continue
      }
      if (tag >>> 3 !== F.FeedMessage.entity || (tag & 7) !== LEN) {
        r.skipType(tag & 7)
        continue
      }
      const entityEnd = r.uint32() + r.pos
      while (r.pos < entityEnd) {
        const t = r.uint32()
        if (t >>> 3 === F.FeedEntity.tripUpdate && (t & 7) === LEN) {
          const end = r.uint32() + r.pos
          onTripUpdate(r, end)
          r.pos = end
        } else r.skipType(t & 7)
      }
    }
  } catch (cause) {
    if (cause instanceof FeedDecodeError) throw cause
    throw new FeedDecodeError('Trip updates feed is not a valid GTFS Realtime message', { cause })
  }
  return h
}

/** Per trip: descriptor, first and last stop id, number of stop time updates. */
export function parseTripSummaries(bytes: Uint8Array): Parsed<RawTripSummary> {
  const items: RawTripSummary[] = []
  let rejected = 0
  const h = walkTripUpdates(bytes, (r, end) => {
    let trip: ReturnType<typeof readTrip> | null = null
    let first: [number, number] | null = null
    let last: [number, number] | null = null
    let count = 0
    let timestamp: number | null = null
    while (r.pos < end) {
      const t = r.uint32()
      const field = t >>> 3
      if (field === F.TripUpdate.trip && (t & 7) === LEN) trip = readTrip(r, r.uint32() + r.pos)
      else if (field === F.TripUpdate.stopTimeUpdate && (t & 7) === LEN) {
        const range = stopIdRange(r, r.uint32() + r.pos)
        if (range[0] >= 0) {
          first ??= range
          last = range
        }
        count++
      } else if (field === F.TripUpdate.timestamp) timestamp = num(r.uint64() as unknown as Longish)
      else r.skipType(t & 7)
    }
    const s = RawTripSummary.safeParse({
      ...(trip ?? {}),
      firstStopId: first ? util.utf8.read(bytes, first[0], first[1]) : null,
      lastStopId: last ? util.utf8.read(bytes, last[0], last[1]) : null,
      stopTimeUpdates: count,
      timestamp,
    })
    if (s.success) items.push(s.data)
    else rejected++
  })
  return { header: h, items, rejected }
}

export const RawTripStop = RawStopTime.omit({ trip: true })
export type RawTripStop = z.infer<typeof RawTripStop>

/** Every stop time update of one trip, in feed order; other trips' stops are not decoded. Empty when the trip is not in the feed. */
export function parseTripStops(bytes: Uint8Array, want: { routeId: string; directionId: number; startDate: string; startTime: string }): Parsed<RawTripStop> {
  const items: RawTripStop[] = []
  let rejected = 0
  const h = walkTripUpdates(bytes, (r, end) => {
    let trip: ReturnType<typeof readTrip> | null = null
    const ranges: Array<[number, number]> = []
    while (r.pos < end) {
      const t = r.uint32()
      const field = t >>> 3
      if (field === F.TripUpdate.trip && (t & 7) === LEN) trip = readTrip(r, r.uint32() + r.pos)
      else if (field === F.TripUpdate.stopTimeUpdate && (t & 7) === LEN) {
        const stuEnd = r.uint32() + r.pos
        ranges.push([r.pos, stuEnd])
        r.pos = stuEnd
      } else r.skipType(t & 7)
    }
    if (items.length || !trip || trip.routeId !== want.routeId || trip.directionId !== want.directionId || trip.startDate !== want.startDate || trip.startTime !== want.startTime) return
    for (const [start, stuEnd] of ranges) {
      r.pos = start
      const [s, e] = stopIdRange(r, stuEnd)
      r.pos = start
      const parsed = RawTripStop.safeParse({ ...readStopTimes(r, stuEnd), stopId: s >= 0 ? util.utf8.read(bytes, s, e) : null })
      if (parsed.success) items.push(parsed.data)
      else rejected++
    }
  })
  return { header: h, items, rejected }
}

/** Stop time updates at the given GTFS stop ids only (matched on raw bytes; other stops are not decoded). */
export function parseStopTimes(bytes: Uint8Array, stopIds: readonly string[]): Parsed<RawStopTime> {
  const enc = new TextEncoder()
  const targets = stopIds.map((id) => ({ id, bytes: enc.encode(id) }))
  const match = (s: number, e: number) => {
    for (const t of targets) {
      if (e - s !== t.bytes.length) continue
      let ok = true
      for (let i = 0; i < t.bytes.length; i++) if (bytes[s + i] !== t.bytes[i]) { ok = false; break }
      if (ok) return t.id
    }
    return null
  }
  const items: RawStopTime[] = []
  let rejected = 0
  const h = walkTripUpdates(bytes, (r, end) => {
    let trip: ReturnType<typeof readTrip> | null = null
    const hits: Array<Omit<RawStopTime, 'trip'>> = []
    while (r.pos < end) {
      const t = r.uint32()
      const field = t >>> 3
      if (field === F.TripUpdate.trip && (t & 7) === LEN) trip = readTrip(r, r.uint32() + r.pos)
      else if (field === F.TripUpdate.stopTimeUpdate && (t & 7) === LEN) {
        const stuEnd = r.uint32() + r.pos
        const start = r.pos
        const [s, e] = stopIdRange(r, stuEnd)
        const id = s >= 0 ? match(s, e) : null
        if (!id) continue
        // Second pass over this update only, now that it is known to be wanted.
        r.pos = start
        hits.push({ stopId: id, ...readStopTimes(r, stuEnd) })
      } else r.skipType(t & 7)
    }
    for (const hit of hits) {
      const s = RawStopTime.safeParse({ ...hit, trip })
      if (s.success) items.push(s.data)
      else rejected++
    }
  })
  return { header: h, items, rejected }
}
