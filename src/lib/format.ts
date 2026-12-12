import type { OperationalStatus, StationRef, StopRef, TransportMode } from '@shared/domain'

const TZ = 'Europe/Helsinki'
const hm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const hms = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })

/** Finnish local time; the UI labels the zone where it matters. */
export const formatTime = (iso: string | null | undefined) => (iso ? hm.format(new Date(iso)) : '—')
export const formatClock = (iso: string | null | undefined) => (iso ? hms.format(new Date(iso)) : '—')

export function formatDelay(seconds: number | null | undefined) {
  if (seconds === null || seconds === undefined) return 'Unknown'
  const m = Math.round(seconds / 60)
  if (m === 0) return 'On time'
  return m > 0 ? `+${m} min` : `${m} min`
}

/** Average delay with one decimal, in the same unit as formatDelay. */
export const formatAverageDelay = (seconds: number) => `${(seconds / 60).toFixed(1)} min`

export function formatAge(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return '—'
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  return `${Math.floor(s / 3600)}h ago`
}

export const STATUS_LABEL: Record<OperationalStatus, string> = {
  on_time: 'On time',
  delayed: 'Delayed',
  cancelled: 'Cancelled',
  unknown: 'Unknown',
}

export const stationName = (s: StationRef | null | undefined) => (s ? (s.name ?? s.code).replace(/ asema$/, '') : '—')

export const trainLabel = (type: string | null | undefined, number: string | number) => [type, number].filter(Boolean).join(' ')

export const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`)

export const formatCoord = (lat: number, lon: number) => `${lat.toFixed(4)}°N ${lon.toFixed(4)}°E`

export const MODE_LABEL: Record<TransportMode, string> = { train: 'Train', bus: 'Bus', tram: 'Tram', metro: 'Metro', ferry: 'Ferry' }
export const MODE_PLURAL: Record<TransportMode, string> = { train: 'Trains', bus: 'Buses', tram: 'Trams', metro: 'Metro', ferry: 'Ferries' }
export const modeLabel = (m: TransportMode | null | undefined) => (m ? MODE_LABEL[m] : 'Unknown mode')
export const PROVIDER_LABEL = { digitraffic: 'Digitraffic', hsl: 'HSL' } as const

export const stopName = (s: StopRef | null | undefined) => (s ? (s.name ?? s.code ?? s.id).replace(/ asema$/, '') : '—')

/** km/h, or a dash when the provider sent no speed (never 0). */
export const formatSpeed = (kmh: number | null | undefined) => (kmh === null || kmh === undefined ? '—' : String(Math.round(kmh)))

/** Compass point for a heading in degrees. */
export function compass(deg: number | null | undefined) {
  if (deg === null || deg === undefined) return '—'
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return `${Math.round(deg)}° ${points[Math.round(deg / 45) % 8]}`
}

export const OCCUPANCY_LABEL: Record<string, string> = {
  empty: 'Empty',
  many_seats_available: 'Many seats',
  few_seats_available: 'Few seats',
  standing_room_only: 'Standing room only',
  crushed_standing_room_only: 'Very crowded',
  full: 'Full',
  not_accepting_passengers: 'Not accepting passengers',
}
