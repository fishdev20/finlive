/**
 * HSL GTFS Realtime feeds over HTTP (public, no API key).
 * Verified 2026-12-12: protobuf (`application/x-protobuf`), FULL_DATASET,
 * served uncompressed; Cache-Control max-age 1 s (positions) / 5 s (others).
 */
import { createHttpClient, type HttpClientOptions, type RetryPolicy, type UpstreamEvent } from '../http'

export const HSL_FEEDS = {
  vehiclePositions: '/realtime/vehicle-positions/v2/hsl',
  tripUpdates: '/realtime/trip-updates/v2/hsl',
  serviceAlerts: '/realtime/service-alerts/v2/hsl',
} as const
export type HslFeed = keyof typeof HSL_FEEDS

export interface HslRealtimeOptions extends RetryPolicy {
  baseUrl: string
  observe?: (event: UpstreamEvent) => void
  now?: () => number
  fetch?: typeof fetch
  sleep?: HttpClientOptions['sleep']
  random?: () => number
}

export interface HslRealtime {
  feed(name: HslFeed, signal?: AbortSignal): Promise<Uint8Array>
  readonly baseUrl: string
}

export function createHslRealtime(options: HslRealtimeOptions): HslRealtime {
  const { baseUrl, ...rest } = options
  const root = baseUrl.replace(/\/+$/, '')
  // Feeds are small and change every second; a shorter budget than rail keeps a slow HSL from holding a page.
  const http = createHttpClient({ timeoutMs: 5000, deadlineMs: 8000, ...rest, provider: 'HSL', headers: { Accept: 'application/x-protobuf' } })
  return {
    baseUrl: root,
    feed: (name, signal) => http.bytes({ url: root + HSL_FEEDS[name], signal }),
  }
}
