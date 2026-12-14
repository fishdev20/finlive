/**
 * What the live map shows besides vehicles: the stops in view, and the stops
 * and routes named by active service alerts.
 */
import { useMemo } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { MAX_STOP_IDS, type BBox, type ServiceAlert, type TransportMode } from '@shared/domain'
import { queries } from '@/lib/api'
import type { LonLat, MapStop } from '@/features/map/transit-map'

/** Below this zoom a screen holds thousands of stops: too many to read or to request. */
export const STOPS_MIN_ZOOM = 13
const STOPS_LIMIT = 1000
/** Viewports snap outwards to this grid (degrees), so small moves reuse the same request. */
const GRID = 0.02

const snap = (b: BBox) => {
  const low = (x: number) => (Math.floor(x / GRID) * GRID).toFixed(2)
  const high = (x: number) => (Math.ceil(x / GRID) * GRID).toFixed(2)
  return [low(b.minLon), low(b.minLat), high(b.maxLon), high(b.maxLat)].join(',')
}

const toMapStop = (s: { id: string; name: string; longitude: number; latitude: number }): MapStop => ({ id: s.id, name: s.name, longitude: s.longitude, latitude: s.latitude })

export function useStopsInView({ enabled, viewport, zoom, modes }: { enabled: boolean; viewport: BBox | null; zoom: number; modes: TransportMode[] }) {
  const near = zoom >= STOPS_MIN_ZOOM
  const active = enabled && near && viewport !== null
  const q = useQuery({ ...queries.stops({ bbox: active ? snap(viewport) : '', mode: modes.length ? modes.join(',') : undefined, limit: STOPS_LIMIT }), enabled: active })
  const stops = useMemo(() => (active && q.data ? q.data.data.map(toMapStop) : null), [active, q.data])
  const note = !enabled ? null : !near ? 'zoom in to see them' : q.isError ? 'unavailable' : !q.data ? 'loading' : q.data.summary.matched > STOPS_LIMIT ? `first ${STOPS_LIMIT} of ${q.data.summary.matched}, zoom in` : `${q.data.summary.matched} around this view`
  return { stops, note }
}

/** More routes than this make an unreadable map, e.g. an alert about every tram line. */
const MAX_ALERT_ROUTES = 12

export function useAlertOverlay(alerts: ServiceAlert[] | undefined, selected: ServiceAlert | null) {
  const ids = useMemo(() => [...new Set((alerts ?? []).flatMap((a) => a.stops))].sort().slice(0, MAX_STOP_IDS), [alerts])
  const stopsQuery = useQuery({ ...queries.stops({ id: ids.join(','), limit: MAX_STOP_IDS }), enabled: ids.length > 0 })
  const stops = useMemo(() => (ids.length && stopsQuery.data ? stopsQuery.data.data.map(toMapStop) : null), [ids, stopsQuery.data])

  const routeIds = selected ? selected.routes.slice(0, MAX_ALERT_ROUTES) : []
  const routes = useQueries({
    queries: routeIds.map((id) => ({ ...queries.route(id), refetchInterval: false as const })),
    combine: (results) => ({
      settled: results.every((r) => !r.isPending),
      // One line per direction: the busiest pattern of each.
      lines: results.flatMap((r) => {
        const patterns = r.data?.data.patterns ?? []
        return [0, 1].flatMap((d) => patterns.filter((p) => p.directionId === d && p.coordinates).sort((a, b) => (b.trips ?? 0) - (a.trips ?? 0)).slice(0, 1).map((p) => p.coordinates as LonLat[]))
      }),
    }),
  })
  // Everything the alert touches, once all of it has loaded, so the map moves a single time.
  const fitTo = useMemo<LonLat[] | null>(() => {
    if (!selected || !routes.settled) return null
    const own = (stops ?? []).filter((s) => selected.stops.includes(s.id)).map((s): LonLat => [s.longitude, s.latitude])
    const points = own.length ? own : routes.lines.flat()
    return points.length ? points : null
  }, [selected, routes, stops])
  return {
    stops,
    lines: selected && routes.lines.length ? routes.lines : null,
    fitTo,
    hiddenRoutes: selected ? Math.max(0, selected.routes.length - MAX_ALERT_ROUTES) : 0,
  }
}
