/** What the inspector reads out of response bodies. No browser APIs, so it is unit-tested in Node. */
import { MAX_STOP_IDS, type ServiceAlert, type VehicleDetail } from '@shared/domain'

/** Reads the applied filters from the response itself, so the table shows what the server did, not what was asked. */
export function appliedFilters(rep: 'html' | 'markdown' | 'json', body: string): [string, string][] | null {
  if (rep === 'json') {
    try {
      const applied = (JSON.parse(body) as { filters?: { applied?: Record<string, string | number | null> } }).filters?.applied
      return applied ? Object.entries(applied).flatMap(([k, v]): [string, string][] => (v === null ? [] : [[k, String(v)]])) : null
    } catch {
      return null
    }
  }
  if (rep !== 'markdown') return null
  if (!/^# (?!Error )/.test(body)) return null
  const line = /^Applied: (.*)$/m.exec(body.slice(body.lastIndexOf('\n## Filters')))?.[1]
  if (!line) return []
  return [...line.matchAll(/`([^`=]+)=([^`]*)`/g)].map((m) => [m[1]!, m[2]!])
}

/** Requests a page can only make once an earlier answer has arrived: stop coordinates and the route shape. */
export function followUpRequests(path: string, answers: { url: string; body: string }[]): string[] {
  const read = <T,>(prefix: string) => {
    const a = answers.find((x) => x.url.startsWith(prefix))
    try {
      return a ? (JSON.parse(a.body) as { data?: T }).data : undefined
    } catch {
      return undefined
    }
  }
  const stops = (ids: string[]) => (ids.length ? [`/api/stops?id=${encodeURIComponent([...new Set(ids)].slice(0, MAX_STOP_IDS).join(','))}&limit=${MAX_STOP_IDS}`] : [])
  if (/^\/transport\/vehicles\//.test(path)) {
    const v = read<VehicleDetail>('/api/vehicles/')
    if (!v) return []
    return [...(v.routeId?.startsWith('hsl:') ? [`/api/routes/${encodeURIComponent(v.routeId)}`] : []), ...stops(v.tripStops?.map((s) => s.stop.id) ?? [])]
  }
  if (/^\/transport(\/(buses|trams|metro|ferries))?(\?|$)/.test(path)) return stops((read<ServiceAlert[]>('/api/disruptions') ?? []).flatMap((a) => a.stops).sort())
  return []
}
