import { Hono, type Context } from 'hono'
import {
  DeparturesQuery,
  DisruptionsQuery,
  RouteId,
  RoutesQuery,
  SCHEMA_VERSION,
  StopDeparturesQuery,
  StopId,
  StopsQuery,
  VehicleId,
  VehiclesQuery,
  StationCode,
  StationsQuery,
  TrainParams,
  TrainsQuery,
} from '@shared/domain'
import { vehiclesToGeoJSON } from '@shared/geo'
import { cacheNamespace, createDefaultStore, createServices, type ServiceDeps, type Services } from './services'
import { MemoryCacheStore, type CacheStore } from './cache/cache'
import { REPRESENTATIONS, negotiate, type Representation } from './http/negotiate'
import { HttpError, toApiError } from './http/errors'
import { renderErrorMarkdown, renderMarkdown, type AnyDocument } from './render/markdown'
import { recordCount, renderJson } from './render/json'
import {
  canonicalUrl,
  homeDocument,
  networkDocument,
  sourcesDocument,
  stationBoardDocument,
  stationInfoDocument,
  stationsDocument,
  trainDocument,
  trainsDocument,
} from './resources/documents'
import {
  MODE_PAGES,
  disruptionsDocument,
  routeDocument,
  routesDocument,
  stopDocument,
  stopsDocument,
  vehicleDocument,
  vehiclesDocument,
} from './resources/transport-documents'
import { filterVehicles } from './services/railway-service'
import { llmsTxt } from './discovery/llms'
import { openApiDocument } from './discovery/openapi'
import { consoleLog, invalidRecords, newTrace, representationOf, type RequestTrace } from './observability/log'

export interface Bindings {
  ASSETS?: Fetcher
  DIGITRAFFIC_BASE_URL: string
  DIGITRAFFIC_USER: string
  /** HSL GTFS Realtime origin; default https://realtime.hsl.fi (no key required). */
  HSL_REALTIME_BASE_URL?: string
  /** Digitransit routing GraphQL endpoint; default the HSL v2 endpoint. */
  DIGITRANSIT_URL?: string
  /** Worker secret (wrangler secret put DIGITRANSIT_SUBSCRIPTION_KEY; .dev.vars locally). Never logged or sent to the browser. */
  DIGITRANSIT_SUBSCRIPTION_KEY?: string
}

type AppEnv = { Bindings: Bindings; Variables: { services: Services; trace: RequestTrace } }
type C = Context<AppEnv>

const ALL: readonly Representation[] = ['html', 'markdown', 'json']
const HTML_ONLY: readonly Representation[] = ['html']

const queryObject = (c: C) => Object.fromEntries(new URL(c.req.url).searchParams)

/** Link header advertising the other representations of this URL (query included: same resource, same filters). */
function alternates(path: string, available: readonly Representation[]) {
  return available.map((r) => `<${path}>; rel="alternate"; type="${REPRESENTATIONS[r]}"`).join(', ')
}

function documentResponse(c: C, doc: AnyDocument, rep: 'markdown' | 'json', vary: boolean) {
  // Encoded once here, so the logged size costs nothing extra.
  const body = new TextEncoder().encode(rep === 'markdown' ? renderMarkdown(doc) : renderJson(doc))
  const records = recordCount(doc)
  c.var.trace.document = {
    bytes: body.byteLength,
    records,
    partial: doc.freshness.sources.some((x) => x.state === 'error') || c.var.trace.cache.some((e) => e.partial),
    stale: doc.freshness.stale,
  }
  const headers = new Headers({
    'Content-Type': `${REPRESENTATIONS[rep]}; charset=utf-8`,
    // private: shared caches (incl. CDNs that ignore Vary) must not store negotiated variants.
    'Cache-Control': 'private, max-age=5',
    'X-Data-Freshness': doc.freshness.stale ? 'stale' : 'fresh',
    'X-Resource-Records': String(records),
    'X-Schema-Version': SCHEMA_VERSION,
  })
  if (vary) headers.set('Vary', 'Accept')
  return new Response(body, { status: 200, headers })
}

function errorResponse(error: unknown, rep: Representation | 'json', vary: boolean) {
  const e = toApiError(error)
  const headers = new Headers({ 'Cache-Control': 'no-store' })
  if (vary) headers.set('Vary', 'Accept')
  if (rep === 'markdown') {
    headers.set('Content-Type', 'text/markdown; charset=utf-8')
    return new Response(renderErrorMarkdown(e.error.status, e.error.code, e.error.message, e.error.details), { status: e.error.status, headers })
  }
  headers.set('Content-Type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(e), { status: e.error.status, headers })
}

function notAcceptable(available: readonly Representation[]) {
  return new Response(
    JSON.stringify({
      error: {
        status: 406,
        code: 'NOT_ACCEPTABLE',
        message: `No acceptable representation. Available: ${available.map((r) => REPRESENTATIONS[r]).join(', ')}`,
      },
    }),
    { status: 406, headers: { 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept', 'Cache-Control': 'no-store' } },
  )
}

/** The SPA shell from Static Assets, re-headed for negotiation. */
const pathAndQuery = (c: C) => {
  const u = new URL(c.req.url)
  return u.pathname + u.search
}

async function spaShell(c: C, available: readonly Representation[]) {
  const path = pathAndQuery(c)
  const asset = c.env.ASSETS ? await c.env.ASSETS.fetch(new Request(new URL('/', c.req.url), { headers: { Accept: 'text/html' } })) : null
  const html = asset?.ok ? await asset.text() : '<!doctype html><title>FinLive</title><div id="root"></div>'
  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      Vary: 'Accept',
      'Cache-Control': 'no-cache',
      ...(available.length > 1 ? { Link: alternates(path, available) } : {}),
    },
  })
}

/** Serves one public URL as HTML (SPA), Markdown or JSON from a single document builder. */
async function negotiated(c: C, build: () => Promise<AnyDocument>, available: readonly Representation[] = ALL) {
  const rep = negotiate(c.req.header('Accept'), available)
  if (!rep) return notAcceptable(available)
  if (rep === 'html') return spaShell(c, available)
  try {
    const res = documentResponse(c, await build(), rep, true)
    res.headers.set('Link', alternates(pathAndQuery(c), available))
    return res
  } catch (error) {
    return errorResponse(error, rep, true)
  }
}

async function api(c: C, build: () => Promise<AnyDocument>) {
  try {
    return documentResponse(c, await build(), 'json', false)
  } catch (error) {
    return errorResponse(error, 'json', false)
  }
}

export function createApp(deps: ServiceDeps = {}) {
  const app = new Hono<AppEnv>()

  // The cache store holds plain data and is shared by the isolate (not durable).
  // Services are created per request because they hold in-flight promises.
  let store: CacheStore | null = deps.store ?? null
  // Memory only (never the Cache API): raw HSL feed bytes and route geometry assets.
  let memoryStore: CacheStore | null = deps.memoryStore ?? null
  const log = deps.log ?? consoleLog
  app.use('*', async (c, next) => {
    const config = {
      baseUrl: c.env.DIGITRAFFIC_BASE_URL,
      user: c.env.DIGITRAFFIC_USER,
      hslRealtimeBaseUrl: c.env.HSL_REALTIME_BASE_URL || undefined,
      digitransitUrl: c.env.DIGITRANSIT_URL || undefined,
      digitransitKey: c.env.DIGITRANSIT_SUBSCRIPTION_KEY || undefined,
    }
    // Bindings are fixed for an isolate's lifetime, so the namespace is too.
    store ??= createDefaultStore(cacheNamespace(config))
    memoryStore ??= new MemoryCacheStore({ now: deps.now })
    const started = Date.now()
    const requestId = c.req.header('cf-ray') ?? crypto.randomUUID()
    const trace = newTrace()
    const assetsBinding = c.env.ASSETS
    const assets = deps.assets ?? (assetsBinding ? (path: string) => assetsBinding.fetch(new Request(new URL(path, c.req.url))) : undefined)
    c.set(
      'services',
      createServices(config, { ...deps, store, memoryStore, assets, trace }),
    )
    c.set('trace', trace)
    await next()
    c.res.headers.set('X-Request-Id', requestId)
    const url = new URL(c.req.url)
    const status = c.res.status
    const doc = trace.document
    // The app shell, errors and discovery documents are small, so reading a copy is cheap.
    const bytes = doc?.bytes ?? (await c.res.clone().arrayBuffer()).byteLength
    log({
      level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
      msg: 'request',
      requestId,
      method: c.req.method,
      path: url.pathname + url.search,
      status,
      representation: representationOf(c.res.headers.get('Content-Type')),
      durationMs: Date.now() - started,
      bytes,
      records: doc?.records ?? null,
      partial: doc?.partial ?? null,
      stale: doc?.stale ?? null,
      invalidRecords: invalidRecords(trace.cache),
      cache: trace.cache,
      upstream: trace.upstream,
    })
  })

  // ---- Internal REST API (JSON only) ---------------------------------------------------------

  app.get('/api/health', (c) =>
    c.json(
      { status: 'ok', service: 'finlive', schemaVersion: SCHEMA_VERSION, time: new Date(c.var.services.now()).toISOString() },
      200,
      { 'Cache-Control': 'no-store' },
    ),
  )

  app.get('/api/network', (c) => api(c, () => networkDocument(c.var.services)))
  app.get('/api/sources', (c) => api(c, () => sourcesDocument(c.var.services)))

  app.get('/api/trains', (c) =>
    api(c, async () => {
      const q = TrainsQuery.parse(queryObject(c))
      return trainsDocument(c.var.services, q, canonicalUrl('/api/trains', new URL(c.req.url).searchParams))
    }),
  )

  app.get('/api/trains.geojson', async (c) => {
    try {
      const q = TrainsQuery.parse(queryObject(c))
      const { vehicles } = await c.var.services.railway.vehicles()
      const page = filterVehicles(vehicles, q).slice(q.offset, q.offset + q.limit)
      return new Response(JSON.stringify(vehiclesToGeoJSON(page)), {
        headers: { 'Content-Type': 'application/geo+json; charset=utf-8', 'Cache-Control': 'private, max-age=5' },
      })
    } catch (error) {
      return errorResponse(error, 'json', false)
    }
  })

  app.get('/api/trains/:date/:number', (c) =>
    api(c, async () => {
      const p = TrainParams.parse(c.req.param())
      return trainDocument(c.var.services, p.date, p.number)
    }),
  )

  app.get('/api/stations', (c) =>
    api(c, async () => {
      const q = StationsQuery.parse(queryObject(c))
      return stationsDocument(c.var.services, q, canonicalUrl('/api/stations', new URL(c.req.url).searchParams))
    }),
  )

  app.get('/api/stations/:code', (c) => api(c, async () => stationInfoDocument(c.var.services, StationCode.parse(c.req.param('code')))))

  app.get('/api/stations/:code/departures', (c) =>
    api(c, async () => {
      const { limit } = DeparturesQuery.parse(queryObject(c))
      return stationBoardDocument(c.var.services, StationCode.parse(c.req.param('code')), limit)
    }),
  )

  // ---- Phase 2: unified transport API ----

  const searchParams = (c: C) => new URL(c.req.url).searchParams

  app.get('/api/vehicles', (c) =>
    api(c, async () => vehiclesDocument(c.var.services, VehiclesQuery.parse(queryObject(c)), { url: canonicalUrl('/api/vehicles', searchParams(c)) })),
  )
  app.get('/api/vehicles/:id', (c) => api(c, async () => vehicleDocument(c.var.services, VehicleId.parse(c.req.param('id')))))
  app.get('/api/routes', (c) => api(c, async () => routesDocument(c.var.services, RoutesQuery.parse(queryObject(c)), canonicalUrl('/api/routes', searchParams(c)))))
  app.get('/api/routes/:id', (c) => api(c, async () => routeDocument(c.var.services, RouteId.parse(c.req.param('id')))))
  app.get('/api/stops', (c) => api(c, async () => stopsDocument(c.var.services, StopsQuery.parse(queryObject(c)), canonicalUrl('/api/stops', searchParams(c)))))
  app.get('/api/stops/:id', (c) => api(c, async () => stopDocument(c.var.services, StopId.parse(c.req.param('id')), null)))
  app.get('/api/stops/:id/departures', (c) =>
    api(c, async () => {
      const { limit } = StopDeparturesQuery.parse(queryObject(c))
      const doc = await stopDocument(c.var.services, StopId.parse(c.req.param('id')), limit)
      return { ...doc, url: canonicalUrl(`/api/stops/${encodeURIComponent(doc.data.stop.id)}/departures`, searchParams(c)) }
    }),
  )
  app.get('/api/disruptions', (c) =>
    api(c, async () => disruptionsDocument(c.var.services, DisruptionsQuery.parse(queryObject(c)), canonicalUrl('/api/disruptions', searchParams(c)))),
  )

  app.all('/api/*', () => errorResponse(new HttpError(404, 'NOT_FOUND', 'Unknown API route. See /openapi.json'), 'json', false))

  // ---- Discovery ---------------------------------------------------------------------------

  app.get('/llms.txt', (c) =>
    c.text(llmsTxt(new URL(c.req.url).origin), 200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }),
  )
  app.get('/openapi.json', (c) => c.json(openApiDocument(new URL(c.req.url).origin), 200, { 'Cache-Control': 'public, max-age=3600' }))

  app.get('/docs', (c) => {
    const rep = negotiate(c.req.header('Accept'), ALL)
    if (!rep) return notAcceptable(ALL)
    if (rep === 'html') return spaShell(c, ALL)
    const origin = new URL(c.req.url).origin
    const headers = { Vary: 'Accept', 'Cache-Control': 'public, max-age=3600' }
    return rep === 'markdown'
      ? c.text(llmsTxt(origin), 200, { ...headers, 'Content-Type': 'text/markdown; charset=utf-8' })
      : c.json(openApiDocument(origin), 200, headers)
  })

  // ---- Negotiated public pages ---------------------------------------------------------------

  app.get('/', (c) => negotiated(c, () => homeDocument(c.var.services)))
  app.get('/network', (c) => negotiated(c, () => networkDocument(c.var.services)))

  app.get('/transport/trains', (c) =>
    negotiated(c, async () => {
      const q = TrainsQuery.parse(queryObject(c))
      return trainsDocument(c.var.services, q, canonicalUrl('/transport/trains', new URL(c.req.url).searchParams))
    }),
  )

  app.get('/transport/trains/:date/:number', (c) =>
    negotiated(c, async () => {
      const p = TrainParams.parse(c.req.param())
      return trainDocument(c.var.services, p.date, p.number)
    }),
  )

  app.get('/stations/:code', (c) =>
    negotiated(c, async () => {
      const { limit } = DeparturesQuery.parse(queryObject(c))
      return stationBoardDocument(c.var.services, StationCode.parse(c.req.param('code')), limit)
    }),
  )

  // ---- Phase 2: unified explorer and transport pages ----

  app.get('/transport', (c) =>
    negotiated(c, async () => vehiclesDocument(c.var.services, VehiclesQuery.parse(queryObject(c)), { url: canonicalUrl('/transport', searchParams(c)) })),
  )
  for (const [slug, mode] of Object.entries(MODE_PAGES)) {
    app.get(`/transport/${slug}`, (c) =>
      negotiated(c, async () => {
        // The preset fixes the mode; a conflicting ?mode= is rejected rather than silently ignored.
        const raw = queryObject(c)
        if (raw.mode !== undefined && raw.mode !== mode) throw new HttpError(400, 'INVALID_QUERY', `/transport/${slug} always shows mode=${mode}; use /transport?mode=… for other modes`)
        const rest = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== 'mode'))
        return vehiclesDocument(c.var.services, VehiclesQuery.parse(rest), { url: canonicalUrl(`/transport/${slug}`, searchParams(c)), preset: mode })
      }),
    )
  }
  app.get('/transport/vehicles/:id', (c) => negotiated(c, async () => vehicleDocument(c.var.services, VehicleId.parse(c.req.param('id')))))
  app.get('/routes', (c) => negotiated(c, async () => routesDocument(c.var.services, RoutesQuery.parse(queryObject(c)), canonicalUrl('/routes', searchParams(c)))))
  app.get('/routes/:id', (c) => negotiated(c, async () => routeDocument(c.var.services, RouteId.parse(c.req.param('id')))))
  app.get('/stops/:id', (c) =>
    negotiated(c, async () => {
      const { limit } = StopDeparturesQuery.parse(queryObject(c))
      return stopDocument(c.var.services, StopId.parse(c.req.param('id')), limit)
    }),
  )
  app.get('/disruptions', (c) =>
    negotiated(c, async () => disruptionsDocument(c.var.services, DisruptionsQuery.parse(queryObject(c)), canonicalUrl('/disruptions', searchParams(c)))),
  )

  // The inspector is an interactive tool with no agent representation.
  app.get('/agent', (c) => (negotiate(c.req.header('Accept'), HTML_ONLY) ? spaShell(c, HTML_ONLY) : notAcceptable(HTML_ONLY)))

  // Other paths routed to the Worker (e.g. /transport/unknown): SPA for browsers, 404 for agents.
  app.notFound((c) => {
    const rep = negotiate(c.req.header('Accept'), ALL)
    if (!rep) return notAcceptable(ALL)
    if (rep === 'html') return spaShell(c, HTML_ONLY)
    return errorResponse(new HttpError(404, 'NOT_FOUND', `No resource at ${new URL(c.req.url).pathname}`), rep, true)
  })

  app.onError((error) => errorResponse(error, 'json', false))

  return app
}
