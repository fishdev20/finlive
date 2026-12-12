/**
 * HSL routes: list from the bundled static index; detail (patterns, stop
 * sequences, provider shapes) from the per-route static asset
 * /data/hsl/routes/{id}.json, fetched once per isolate per day.
 *
 * Railway trains are not routes in Digitraffic; their geometry is inferred on
 * the client from track centrelines (geometrySource `inferred-track`).
 */
import { z } from 'zod'
import type { Route, RoutePattern, RoutesQuery } from '@shared/domain'
import type { SnapshotCache } from '../cache/cache'
import { HSL_STATIC, fromHslId } from '../providers/hsl/static'
import { MODE_ORDER } from './transport-service'

export type AssetFetcher = (path: string) => Promise<Response>

const RouteAsset = z.object({
  id: z.string(),
  patterns: z.array(
    z.object({
      id: z.string(),
      directionId: z.number().int(),
      headsign: z.string().nullable(),
      trips: z.number().int(),
      stops: z.array(z.string()),
      coordinates: z.array(z.tuple([z.number(), z.number()])),
    }),
  ),
})

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
/** Natural order for route names: 2 < 10 < 10A < 550. */
const natural = (a: string, b: string) => a.localeCompare(b, 'fi', { numeric: true })

export class RouteService {
  private readonly assets: AssetFetcher | null
  private readonly cache: SnapshotCache

  constructor(assets: AssetFetcher | null, memoryCache: SnapshotCache) {
    this.assets = assets
    this.cache = memoryCache
  }

  list(q: RoutesQuery): Route[] {
    const needle = q.search ? fold(q.search) : null
    return HSL_STATIC.routes
      .filter((r) => !q.mode || (r.mode !== null && q.mode.includes(r.mode)))
      .filter((r) => !needle || fold(r.shortName) === needle || fold(r.shortName).startsWith(needle) || (r.longName && fold(r.longName).includes(needle)))
      .map((r): Route => ({ id: r.id, provider: 'hsl', mode: r.mode, shortName: r.shortName, longName: r.longName }))
      .sort((a, b) => MODE_ORDER.indexOf(a.mode) - MODE_ORDER.indexOf(b.mode) || natural(a.shortName, b.shortName) || a.id.localeCompare(b.id))
  }

  /** Route with patterns; patterns is [] when the geometry asset is unavailable (warning returned). */
  async get(id: string): Promise<{ route: Route | null; warnings: string[] }> {
    const gtfsId = fromHslId(id)
    const r = gtfsId ? HSL_STATIC.route(gtfsId) : null
    if (!r) return { route: null, warnings: [] }
    const base: Route = { id: r.id, provider: 'hsl', mode: r.mode, shortName: r.shortName, longName: r.longName }
    if (!this.assets) return { route: { ...base, patterns: [] }, warnings: ['Route geometry assets are not available in this environment.'] }
    try {
      const snap = await this.cache.get(`hsl.route-asset:${r.routeId}`, { ttlSeconds: 86_400, staleSeconds: 0 }, async () => {
        const res = await this.assets!(`/data/hsl/routes/${encodeURIComponent(r.routeId)}.json`)
        if (!res.ok) throw new Error(`route asset ${res.status}`)
        return RouteAsset.parse(await res.json())
      })
      const patterns: RoutePattern[] = snap.value.patterns.map((p) => ({
        id: p.id,
        directionId: p.directionId,
        headsign: p.headsign,
        trips: p.trips,
        stops: p.stops.map((s) => HSL_STATIC.stopRef(s)),
        coordinates: p.coordinates.length >= 2 ? p.coordinates : null,
        geometrySource: p.coordinates.length >= 2 ? 'provider-shape' : null,
      }))
      return { route: { ...base, patterns }, warnings: [] }
    } catch (e) {
      return { route: { ...base, patterns: [] }, warnings: [`Route geometry could not be loaded (${e instanceof Error ? e.message : String(e)}).`] }
    }
  }
}
