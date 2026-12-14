import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { RoutePattern, TransitVehicle } from '@shared/domain'
import { queries } from '@/lib/api'
import type { LonLat } from '@/features/map/transit-map'
import { useRailRoute } from '@/features/map/use-rail-route'
import { isHslId } from './derived-heading'

export interface VehicleRoute {
  lines: LonLat[][] | null
  /**
   * shape: the operator's published route. track: inferred by FinLive along the
   * railway. approximate: inferred, with parts drawn straight.
   */
  basis: 'shape' | 'track' | 'approximate' | null
}

/** The route's main pattern in the vehicle's direction; the busiest pattern when no direction is known. */
export function patternFor(patterns: RoutePattern[] | undefined, directionId: number | null | undefined): RoutePattern | null {
  return [...(patterns ?? [])].sort((a, b) => Number(b.directionId === directionId) - Number(a.directionId === directionId) || (b.trips ?? 0) - (a.trips ?? 0))[0] ?? null
}

/** Route line of one vehicle: HSL's shape where there is one, else the inferred track of a Digitraffic train. */
export function useVehicleRoute(vehicle: TransitVehicle | null): VehicleRoute {
  const routeId = vehicle?.routeId && isHslId(vehicle.routeId) ? vehicle.routeId : null
  const route = useQuery({ ...queries.route(routeId ?? ''), enabled: Boolean(routeId), refetchInterval: false })
  const directionId = vehicle?.trip?.directionId
  const shape = useMemo(() => patternFor(route.data?.data.patterns, directionId)?.coordinates ?? null, [route.data, directionId])
  const rail = useRailRoute(!routeId && vehicle?.rail ? { date: vehicle.rail.departureDate, number: vehicle.rail.trainNumber } : null)
  return useMemo<VehicleRoute>(() => {
    if (routeId) return { lines: shape ? [shape] : null, basis: shape ? 'shape' : null }
    if (rail && rail.coordinates.length > 1) return { lines: [rail.coordinates], basis: rail.alongTrack ? 'track' : 'approximate' }
    return { lines: null, basis: null }
  }, [routeId, shape, rail])
}

/** What the line on the map is, so an inferred route is never taken for a published one. */
export const ROUTE_NOTE = {
  shape: 'Yellow line: this route in the vehicle’s direction (HSL shape).',
  track: 'Yellow dashes: route inferred by FinLive along the railway track, not published by the operator.',
  approximate: 'Yellow dashes: route inferred by FinLive; parts without track data are drawn straight.',
} as const

/** The same, short enough to sit on a small map. */
export const ROUTE_NOTE_SHORT = { shape: 'Route: HSL shape', track: 'Route: inferred along the track', approximate: 'Route: inferred, partly straight' } as const
