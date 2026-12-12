import { CloudflareCacheStore, LayeredCacheStore, MemoryCacheStore, SnapshotCache, type CacheStore } from '../cache/cache'
import { createDigitrafficClient } from '../providers/digitraffic/client'
import { createDigitrafficRail } from '../providers/digitraffic/rail'
import { createHslRealtime } from '../providers/hsl/client'
import { createGraphQLClient } from '../providers/digitransit/client'
import { DIGITRANSIT_HSL_URL } from '../providers/digitransit/departures'
import { HslService } from './hsl-service'
import { TransportService } from './transport-service'
import { StopService } from './stop-service'
import { RouteService, type AssetFetcher } from './route-service'
import { NetworkService } from './network-service'
import { RailwayService } from './railway-service'
import { StationService } from './station-service'
import type { RequestLogEntry, RequestTrace } from '../observability/log'
import { SCHEMA_VERSION } from '@shared/domain'

export interface ServiceConfig {
  baseUrl: string
  user: string
  /** HSL GTFS-RT origin; default https://realtime.hsl.fi */
  hslRealtimeBaseUrl?: string
  /** Digitransit routing GraphQL endpoint; default the HSL v2 endpoint. */
  digitransitUrl?: string
  /** Worker secret DIGITRANSIT_SUBSCRIPTION_KEY. Without it, departures use HSL trip updates. */
  digitransitKey?: string
}

export interface ServiceDeps {
  fetch?: typeof fetch
  store?: CacheStore
  /** Per-isolate memory store for values that must not go to L2 (raw feed bytes, static assets). */
  memoryStore?: CacheStore
  /** Reads a static asset (Workers ASSETS binding); used for per-route geometry. */
  assets?: AssetFetcher
  now?: () => number
  /** Overrides for the HTTP client, e.g. no retry delays in tests. */
  client?: { timeoutMs?: number; maxRetries?: number; deadlineMs?: number; sleep?: (ms: number) => Promise<void> }
  /** Per-request collector for cache and upstream events (see observability/log.ts). */
  trace?: RequestTrace
  /** Request log sink; defaults to one JSON line on console. */
  log?: (entry: RequestLogEntry) => void
}

export interface Services {
  railway: RailwayService
  stations: StationService
  network: NetworkService
  hsl: HslService
  transport: TransportService
  stops: StopService
  routes: RouteService
  digitransitConfigured: boolean
  now: () => number
}

/**
 * Namespace for shared (L2) cache keys: a hash of the upstream URLs and the
 * schema version. Deployments or local servers that share one Cache API store
 * but point at different upstreams (production vs the e2e fixture server)
 * never read each other's snapshots, and a schema change starts cold.
 * Secrets are not part of it.
 */
export function cacheNamespace(config: Pick<ServiceConfig, 'baseUrl' | 'hslRealtimeBaseUrl' | 'digitransitUrl'>) {
  const text = [SCHEMA_VERSION, config.baseUrl, config.hslRealtimeBaseUrl ?? '', config.digitransitUrl ?? ''].join('|')
  let h = 0x811c9dc5 // FNV-1a, 32-bit: not security relevant, only a key prefix
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

/** Cloudflare Cache API when available (Workers runtime), else memory only. Share one per isolate. */
export function createDefaultStore(namespace = 'default'): CacheStore {
  const memory = new MemoryCacheStore()
  const cfCaches = (globalThis as { caches?: CacheStorage & { default?: Cache } }).caches
  return cfCaches?.default ? new LayeredCacheStore([memory, new CloudflareCacheStore(cfCaches.default, `https://snapshot-cache.finlive.internal/${namespace}`)]) : memory
}

export function createServices(config: ServiceConfig, deps: ServiceDeps = {}): Services {
  const now = deps.now ?? Date.now
  const client = createDigitrafficClient({
    baseUrl: config.baseUrl,
    user: config.user,
    fetch: deps.fetch,
    observe: deps.trace ? (e) => deps.trace!.upstream.push(e) : undefined,
    ...deps.client,
  })
  const rail = createDigitrafficRail(client)
  // Per-request: holds in-flight promises, which must not cross request boundaries in Workers.
  const cache = new SnapshotCache(deps.store ?? createDefaultStore(), now, deps.trace ? (e) => deps.trace!.cache.push(e) : undefined)
  const stations = new StationService(rail, cache)
  const railway = new RailwayService(rail, cache, stations, now)
  const observe = deps.trace ? (e: Parameters<NonNullable<Parameters<typeof createHslRealtime>[0]['observe']>>[0]) => deps.trace!.upstream.push(e) : undefined
  const realtime = createHslRealtime({ baseUrl: config.hslRealtimeBaseUrl ?? 'https://realtime.hsl.fi', fetch: deps.fetch, observe, ...deps.client })
  const memory = new SnapshotCache(deps.memoryStore ?? new MemoryCacheStore({ now }), now, deps.trace ? (e) => deps.trace!.cache.push(e) : undefined)
  const digitransit = config.digitransitKey
    ? createGraphQLClient({
        url: config.digitransitUrl ?? DIGITRANSIT_HSL_URL,
        provider: 'Digitransit',
        headers: { 'digitransit-subscription-key': config.digitransitKey },
        fetch: deps.fetch,
        observe,
        timeoutMs: 5000,
        deadlineMs: 8000,
        ...deps.client,
      })
    : null
  const hsl = new HslService(realtime, cache, memory, now, digitransit)
  const transport = new TransportService(railway, hsl)
  return {
    railway,
    stations,
    network: new NetworkService(railway, transport, hsl),
    hsl,
    transport,
    stops: new StopService(stations, hsl),
    routes: new RouteService(deps.assets ?? null, memory),
    digitransitConfigured: digitransit !== null,
    now,
  }
}
