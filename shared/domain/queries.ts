/**
 * Query parameter schemas shared by the Worker (validation) and the React app
 * (building URLs). Values arrive as strings, so numbers are coerced.
 */
import { z } from 'zod'
import { OperationalStatus, TransportMode } from './models'
import { ProviderId } from './transit'

export const MAX_TRAINS_LIMIT = 500
export const MAX_STATIONS_LIMIT = 1000

/** `minLon,minLat,maxLon,maxLat`, WGS84. */
export const BBox = z
  .string()
  .transform((value, ctx) => {
    const parts = value.split(',').map((p) => Number(p.trim()))
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
      ctx.addIssue({ code: 'custom', message: 'bbox must be minLon,minLat,maxLon,maxLat' })
      return z.NEVER
    }
    const [minLon, minLat, maxLon, maxLat] = parts as [number, number, number, number]
    if (minLon > maxLon || minLat > maxLat) {
      ctx.addIssue({ code: 'custom', message: 'bbox min values must not exceed max values' })
      return z.NEVER
    }
    if (minLat < -90 || maxLat > 90 || minLon < -180 || maxLon > 180) {
      ctx.addIssue({ code: 'custom', message: 'bbox is outside WGS84 bounds' })
      return z.NEVER
    }
    return { minLon, minLat, maxLon, maxLat }
  })
export type BBox = { minLon: number; minLat: number; maxLon: number; maxLat: number }

const csv = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((s) => s.split(',').map((p) => p.trim()).filter(Boolean))
    .pipe(z.array(item).min(1))

const optionalNumber = (min: number, max: number) => z.coerce.number().min(min).max(max).optional()

export const TrainsQuery = z
  .object({
    /** Comma-separated train types, e.g. `IC,S,HL`. Case-insensitive. */
    trainType: csv(z.string().max(10).transform((s) => s.toUpperCase())).optional(),
    operator: z.string().max(20).transform((s) => s.toLowerCase()).optional(),
    minSpeed: optionalNumber(0, 400),
    maxSpeed: optionalNumber(0, 400),
    /** Minimum delay in minutes. Trains with unknown delay never match. */
    minDelay: optionalNumber(-1440, 1440),
    status: csv(OperationalStatus).optional(),
    bbox: BBox.optional(),
    /** Matches train number, type+number (`IC 9`), commuter line, or origin/destination/next station name or code. */
    search: z.string().trim().min(1).max(60).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_TRAINS_LIMIT).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
  .refine((q) => q.minSpeed === undefined || q.maxSpeed === undefined || q.minSpeed <= q.maxSpeed, {
    message: 'minSpeed must not exceed maxSpeed',
    path: ['minSpeed'],
  })
export type TrainsQuery = z.output<typeof TrainsQuery>
export type TrainsQueryInput = z.input<typeof TrainsQuery>

export const StationsQuery = z
  .object({
    search: z.string().trim().min(1).max(60).optional(),
    bbox: BBox.optional(),
    passenger: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
    limit: z.coerce.number().int().min(1).max(MAX_STATIONS_LIMIT).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
export type StationsQuery = z.output<typeof StationsQuery>

export const DeparturesQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict()
export type DeparturesQuery = z.output<typeof DeparturesQuery>

export const TrainParams = z.object({
  date: z.iso.date(),
  number: z.coerce.number().int().min(1).max(999999),
})
export type TrainParams = z.output<typeof TrainParams>

export const StationCode = z
  .string()
  .regex(/^[A-Za-zÅÄÖåäö0-9_]{1,10}$/, 'invalid station code')
  .transform((s) => s.toUpperCase())

export const inBBox = (lon: number, lat: number, b: BBox) =>
  lon >= b.minLon && lon <= b.maxLon && lat >= b.minLat && lat <= b.maxLat

// ---- Phase 2: unified transport -------------------------------------------------------------

export const MAX_VEHICLES_LIMIT = 2000
export const MAX_STOPS_LIMIT = 1000
/** Upper bound for ?id= on /api/stops. */
export const MAX_STOP_IDS = 100
export const MAX_ROUTES_LIMIT = 500
export const MAX_DISRUPTIONS_LIMIT = 200
/** Upper bound for radius searches, in metres. */
export const MAX_RADIUS_METERS = 50_000
export const DEFAULT_RADIUS_METERS = 1000

/** lat/lon/radius: a circle in WGS84 degrees and metres. Both lat and lon, or neither. */
const spatial = {
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
  /** Metres, 1–50,000; defaults to 1000 when lat/lon are given. */
  radius: z.coerce.number().min(1).max(MAX_RADIUS_METERS).optional(),
  bbox: BBox.optional(),
}

type SpatialInput = { lat?: number; lon?: number; radius?: number }
const spatialRules = <T extends z.ZodType<SpatialInput & Record<string, unknown>>>(schema: T) =>
  schema
    .refine((q) => (q.lat === undefined) === (q.lon === undefined), { message: 'lat and lon must be given together', path: ['lat'] })
    .refine((q) => q.radius === undefined || q.lat !== undefined, { message: 'radius needs lat and lon', path: ['radius'] })

export const VehicleSort = z.enum(['default', 'delay', 'speed', 'distance', 'observed'])

export const VehiclesQuery = spatialRules(
  z
    .object({
      /** Comma-separated: train, bus, tram, metro, ferry. */
      mode: csv(TransportMode).optional(),
      /** Comma-separated: digitraffic, hsl. A merged train matches either provider. */
      provider: csv(ProviderId).optional(),
      /** Comma-separated route names or ids, e.g. `550,M1,R` or `hsl:2550`. Case-insensitive. */
      route: csv(z.string().max(40)).optional(),
      operator: z.string().max(20).optional(),
      search: z.string().trim().min(1).max(60).optional(),
      minSpeed: optionalNumber(0, 400),
      maxSpeed: optionalNumber(0, 400),
      /** Minimum delay in SECONDS. Unknown delay never matches. */
      minDelay: z.coerce.number().int().min(-86_400).max(86_400).optional(),
      status: csv(OperationalStatus).optional(),
      ...spatial,
      sort: VehicleSort.optional(),
      limit: z.coerce.number().int().min(1).max(MAX_VEHICLES_LIMIT).default(100),
      offset: z.coerce.number().int().min(0).default(0),
    })
    .strict(),
)
  .refine((q) => q.minSpeed === undefined || q.maxSpeed === undefined || q.minSpeed <= q.maxSpeed, { message: 'minSpeed must not exceed maxSpeed', path: ['minSpeed'] })
  .refine((q) => q.sort !== 'distance' || q.lat !== undefined, { message: 'sort=distance needs lat and lon', path: ['sort'] })
export type VehiclesQuery = z.output<typeof VehiclesQuery>
export type VehiclesQueryInput = z.input<typeof VehiclesQuery>

export const StopsQuery = spatialRules(
  z
    .object({
      provider: csv(ProviderId).optional(),
      mode: csv(TransportMode).optional(),
      /** Comma-separated canonical stop ids, at most 100. */
      id: csv(z.string().max(40)).refine((ids) => ids.length <= MAX_STOP_IDS, `at most ${MAX_STOP_IDS} ids`).optional(),
      /** Stops on these routes' main patterns (route names or ids). */
      route: csv(z.string().max(40)).optional(),
      search: z.string().trim().min(1).max(60).optional(),
      ...spatial,
      limit: z.coerce.number().int().min(1).max(MAX_STOPS_LIMIT).default(100),
      offset: z.coerce.number().int().min(0).default(0),
    })
    .strict(),
)
export type StopsQuery = z.output<typeof StopsQuery>

export const RoutesQuery = z
  .object({
    mode: csv(TransportMode).optional(),
    search: z.string().trim().min(1).max(60).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_ROUTES_LIMIT).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
export type RoutesQuery = z.output<typeof RoutesQuery>

export const DisruptionsQuery = z
  .object({
    mode: csv(TransportMode).optional(),
    route: csv(z.string().max(40)).optional(),
    stop: csv(z.string().max(40)).optional(),
    /** `active` (default): in an active period now. `all`: everything the feed lists. */
    include: z.enum(['active', 'all']).default('active'),
    /** Preferred text language; falls back to Finnish, then any. */
    lang: z.enum(['en', 'fi', 'sv']).default('en'),
    limit: z.coerce.number().int().min(1).max(MAX_DISRUPTIONS_LIMIT).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
export type DisruptionsQuery = z.output<typeof DisruptionsQuery>

export const StopDeparturesQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict()
export type StopDeparturesQuery = z.output<typeof StopDeparturesQuery>

/** Canonical ids. Percent-encode them in URLs (`hsl:18/168` → `hsl%3A18%2F168`). */
export const VehicleId = z.string().regex(/^(hsl:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+|hsl:[A-Za-z0-9_.-]+|digitraffic-rail:\d{4}-\d{2}-\d{2}:\d{1,6})$/, 'invalid vehicle id')
export const StopId = z.string().regex(/^(hsl:[A-Za-z0-9_]{1,20}|digitraffic-rail:[A-Za-zÅÄÖåäö0-9_]{1,10})$/, 'invalid stop id')
export const RouteId = z.string().regex(/^hsl:[A-Za-z0-9_]{1,20}$/, 'invalid route id')
