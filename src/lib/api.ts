/**
 * Typed access to FinLive's own REST API. The app only sees the shared
 * resource documents, never Digitraffic payloads.
 */
import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import type {
  ApiError,
  DisruptionsDocument,
  RouteDocument,
  RoutesDocument,
  StopDocument,
  StopsDocument,
  VehicleDocument,
  VehiclesDocument,
  VehiclesQueryInput,
  NetworkDocument,
  SourcesDocument,
  StationDocument,
  StationsDocument,
  TrainDocument,
  TrainsDocument,
  TrainsQueryInput,
} from '@shared/domain'
import type { RailNetworkDoc } from '@shared/rail-route'

export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** The server says the item does not exist. A definite answer, unlike a failed connection. */
export const isGone = (e: unknown) => e instanceof ApiRequestError && (e.status === 404 || e.status === 400)

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, { headers: { Accept: 'application/json' }, signal })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new ApiRequestError(0, 'NETWORK', 'Could not reach FinLive. Check your connection.')
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null
    throw new ApiRequestError(res.status, body?.error.code ?? 'HTTP_ERROR', body?.error.message ?? `Request failed (${res.status})`)
  }
  return (await res.json()) as T
}

/** Serialises a query input into a stable query string (sorted keys, empties dropped). */
export function toSearch(q: object): string {
  return trainsSearch(q as TrainsQueryInput)
}

/** Serialises a TrainsQuery input into a stable query string (sorted keys, empties dropped). */
export function trainsSearch(q: TrainsQueryInput): string {
  const entries = Object.entries(q)
    .filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : String(v)] as [string, string])
    .sort(([a], [b]) => a.localeCompare(b))
  return entries.length ? `?${new URLSearchParams(entries)}` : ''
}

// Refetch cadence follows the server snapshot TTLs.
export const queries = {
  network: () =>
    queryOptions({
      queryKey: ['network'],
      queryFn: ({ signal }) => getJson<NetworkDocument>('/api/network', signal),
      refetchInterval: 15_000,
    }),
  trains: (q: TrainsQueryInput, live = true) =>
    queryOptions({
      queryKey: ['trains', trainsSearch(q)],
      queryFn: ({ signal }) => getJson<TrainsDocument>(`/api/trains${trainsSearch(q)}`, signal),
      refetchInterval: live ? 10_000 : false,
      placeholderData: keepPreviousData,
    }),
  train: (date: string, number: string | number) =>
    queryOptions({
      queryKey: ['train', date, String(number)],
      queryFn: ({ signal }) => getJson<TrainDocument>(`/api/trains/${date}/${number}`, signal),
      refetchInterval: 20_000,
      retry: (n, e) => !(e instanceof ApiRequestError && e.status < 500) && n < 2,
    }),
  stations: () =>
    queryOptions({
      queryKey: ['stations', 'passenger'],
      queryFn: ({ signal }) => getJson<StationsDocument>('/api/stations?passenger=true&limit=1000', signal),
      staleTime: 60 * 60_000,
    }),
  allStations: () =>
    queryOptions({
      queryKey: ['stations', 'all'],
      queryFn: ({ signal }) => getJson<StationsDocument>('/api/stations?limit=1000', signal),
      staleTime: 60 * 60_000,
    }),
  /** Static railway centreline network (built by scripts/build-rail-network.mjs); never changes at runtime. */
  railNetwork: () =>
    queryOptions({
      queryKey: ['rail-network'],
      queryFn: async ({ signal }) => {
        const res = await fetch('/data/rail-network.json', { signal })
        if (!res.ok) throw new ApiRequestError(res.status, 'NETWORK_ASSET', `Track geometry unavailable (${res.status})`)
        return (await res.json()) as RailNetworkDoc
      },
      staleTime: Infinity,
      gcTime: Infinity,
      retry: 1,
    }),
  board: (code: string) =>
    queryOptions({
      queryKey: ['board', code],
      queryFn: ({ signal }) => getJson<StationDocument>(`/api/stations/${encodeURIComponent(code)}/departures`, signal),
      refetchInterval: 30_000,
      retry: (n, e) => !(e instanceof ApiRequestError && e.status < 500) && n < 2,
    }),
  sources: () =>
    queryOptions({
      queryKey: ['sources'],
      queryFn: ({ signal }) => getJson<SourcesDocument>('/api/sources', signal),
      refetchInterval: 30_000,
    }),

  // ---- Phase 2: unified transport ----
  vehicles: (q: VehiclesQueryInput, live = true) =>
    queryOptions({
      queryKey: ['vehicles', toSearch(q)],
      queryFn: ({ signal }) => getJson<VehiclesDocument>(`/api/vehicles${toSearch(q)}`, signal),
      // HSL positions are cached 10 s by the Worker; polling faster only returns the same snapshot.
      refetchInterval: live ? 10_000 : false,
      placeholderData: keepPreviousData,
    }),
  vehicle: (id: string) =>
    queryOptions({
      queryKey: ['vehicle', id],
      queryFn: ({ signal }) => getJson<VehicleDocument>(`/api/vehicles/${encodeURIComponent(id)}`, signal),
      refetchInterval: 10_000,
      retry: (n, e) => !(e instanceof ApiRequestError && e.status < 500) && n < 2,
    }),
  routes: (q: { mode?: string; search?: string; limit?: number }) =>
    queryOptions({
      queryKey: ['routes', toSearch(q)],
      queryFn: ({ signal }) => getJson<RoutesDocument>(`/api/routes${toSearch(q)}`, signal),
      staleTime: 60 * 60_000,
      placeholderData: keepPreviousData,
    }),
  route: (id: string) =>
    queryOptions({
      queryKey: ['route', id],
      queryFn: ({ signal }) => getJson<RouteDocument>(`/api/routes/${encodeURIComponent(id)}`, signal),
      refetchInterval: 30_000,
      retry: (n, e) => !(e instanceof ApiRequestError && e.status < 500) && n < 2,
    }),
  stops: (q: { search?: string; route?: string; id?: string; mode?: string; bbox?: string; lat?: number; lon?: number; radius?: number; limit?: number }) =>
    queryOptions({
      queryKey: ['stops', toSearch(q)],
      queryFn: ({ signal }) => getJson<StopsDocument>(`/api/stops${toSearch(q)}`, signal),
      staleTime: 60 * 60_000,
      placeholderData: keepPreviousData,
    }),
  stop: (id: string, limit = 20) =>
    queryOptions({
      queryKey: ['stop', id, limit],
      queryFn: ({ signal }) => getJson<StopDocument>(`/api/stops/${encodeURIComponent(id)}/departures?limit=${limit}`, signal),
      refetchInterval: 30_000,
      retry: (n, e) => !(e instanceof ApiRequestError && e.status < 500) && n < 2,
    }),
  disruptions: (q: { mode?: string; include?: 'active' | 'all'; lang?: string }) =>
    queryOptions({
      queryKey: ['disruptions', toSearch(q)],
      queryFn: ({ signal }) => getJson<DisruptionsDocument>(`/api/disruptions${toSearch(q)}`, signal),
      refetchInterval: 60_000,
      placeholderData: keepPreviousData,
    }),
}
