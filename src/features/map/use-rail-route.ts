/**
 * A train's route along the real track: every operating point it passes,
 * matched onto Digitraffic's track centrelines. Digitraffic publishes no route
 * shapes, so this is inferred; the maps draw it dashed. Falls back to straight
 * stop-to-stop lines when the track asset is unavailable.
 */
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { buildRailGraph, routeAlongTrack, type LonLat } from '@shared/rail-route'
import { queries } from '@/lib/api'

export interface RailRoute {
  coordinates: LonLat[]
  /** False when some parts had no track data and are drawn straight. */
  alongTrack: boolean
}

export function useRailRoute(train: { date: string; number: string | number } | null): RailRoute | null {
  const enabled = train !== null
  const detail = useQuery({ ...queries.train(train?.date ?? '', train?.number ?? ''), enabled })
  const allStations = useQuery({ ...queries.allStations(), enabled })
  const network = useQuery({ ...queries.railNetwork(), enabled })
  const graph = useMemo(() => (network.data ? buildRailGraph(network.data) : null), [network.data])
  // Keyed on the route itself, not the whole response: the detail refetches every 20 s, and TanStack
  // Query keeps the same routeStations array reference while it is unchanged, so matching runs once per train.
  const routeStations = detail.data?.data.routeStations
  const stopKey = detail.data?.data.timetable.map((e) => e.station.code).join(' ')
  return useMemo(() => {
    const all = allStations.data?.data
    if (!enabled || !routeStations || !all) return null
    const byCode = new Map(all.map((s) => [s.code, [s.longitude, s.latitude] as LonLat]))
    const locate = (codes: string[]) => codes.map((c) => byCode.get(c)).filter((p): p is LonLat => Boolean(p))
    if (graph) {
      const r = routeAlongTrack(graph, locate(routeStations))
      return { coordinates: r.coordinates, alongTrack: r.unmatchedLegs === 0 }
    }
    if (!network.isError || !stopKey) return null
    return { coordinates: locate(stopKey.split(' ').filter((c, i, arr) => i === 0 || c !== arr[i - 1])), alongTrack: false }
  }, [enabled, routeStations, stopKey, allStations.data, graph, network.isError])
}
