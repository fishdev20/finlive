/**
 * Multimodal MapLibre map: one GeoJSON source per data set, symbol layers for
 * vehicles (mode icon + separate heading arrow) and labels. The map is created
 * once; every refresh only calls setData on the sources.
 *
 * Phase 1's RailMap stays as it is for the railway pages; this component
 * shares its basemap treatment (map-style.ts).
 */
import { useEffect, useRef, useState } from 'react'
import { FullscreenControl, LngLatBounds, Map as MlMap, NavigationControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { BBox, TransitVehicle } from '@shared/domain'
import { cn } from '@/lib/utils'
import { useTheme } from '@/lib/theme'
import { MapSkeleton } from '@/components/skeletons'
import { addAttribution } from './attribution'
import { BASEMAP_STYLE, FINLAND_CENTER, readMapColors, themeBasemap } from './map-style'
import { addTransitImages } from './transit-sprites'
import { vehicleFeatures } from './transit-features'

setWorkerUrl(workerUrl)

export type LonLat = [number, number]

export interface MapStop {
  id: string
  name: string
  longitude: number
  latitude: number
}

export interface TransitMapProps {
  vehicles?: TransitVehicle[]
  /** Headings FinLive derived from consecutive positions, for vehicles whose provider sends none. */
  derivedHeadings?: ReadonlyMap<string, number>
  selectedId?: string | null
  onSelectVehicle?: (id: string | null) => void
  /** Keep the selected vehicle centred as it moves. */
  follow?: boolean
  /** Route geometry: one or more lines; the first is drawn emphasised. */
  lines?: LonLat[][] | null
  /** The lines were inferred by FinLive rather than published by an operator: drawn dashed. */
  linesInferred?: boolean
  stops?: MapStop[] | null
  /** Stops named by a service alert: a warning marker at every zoom. */
  alertStops?: MapStop[] | null
  /** Routes affected by the chosen service alert. */
  alertLines?: LonLat[][] | null
  onSelectStop?: (id: string) => void
  /** Single highlighted point (stop and vehicle pages). */
  point?: { longitude: number; latitude: number } | null
  /** Fit the view to these coordinates once, when they first arrive. */
  fitTo?: LonLat[] | null
  onViewportChange?: (bbox: BBox, zoom: number) => void
  interactive?: boolean
  fullscreenContainer?: React.RefObject<HTMLElement | null>
  initialCenter?: LonLat
  initialZoom?: number
  label?: string
  className?: string
}

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
/** Every colour on the map, for the current theme: basemap, sprites and FinLive's own layers. */
function applyTheme(map: MlMap) {
  const c = readMapColors()
  themeBasemap(map, c)
  addTransitImages(map, c)
  map.setPaintProperty('lines-secondary', 'line-color', c.line)
  map.setPaintProperty('alert-lines', 'line-color', c.delayed)
  map.setPaintProperty('lines-casing', 'line-color', c.selectedEdge)
  map.setPaintProperty('lines-primary', 'line-color', c.selected)
  map.setPaintProperty('stops', 'circle-color', c.land)
  map.setPaintProperty('stops', 'circle-stroke-color', c.ink)
  map.setPaintProperty('point', 'circle-color', c.selected)
  map.setPaintProperty('point', 'circle-stroke-color', c.selectedEdge)
  for (const id of ['stop-labels', 'alert-stop-labels', 'vehicle-labels']) {
    map.setPaintProperty(id, 'text-color', c.ink)
    map.setPaintProperty(id, 'text-halo-color', c.land)
  }
}

const stopFeatures = (stops: MapStop[] | null): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: (stops ?? []).map((s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.longitude, s.latitude] }, properties: { id: s.id, name: s.name } })),
})

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function TransitMap({
  vehicles,
  derivedHeadings,
  selectedId = null,
  onSelectVehicle,
  follow = false,
  lines = null,
  linesInferred = false,
  stops = null,
  alertStops = null,
  alertLines = null,
  onSelectStop,
  point = null,
  fitTo = null,
  onViewportChange,
  interactive = true,
  fullscreenContainer,
  initialCenter,
  initialZoom,
  label = 'Transport map',
  className,
}: TransitMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MlMap | null>(null)
  const [ready, setReady] = useState(false)
  const theme = useTheme()
  const [basemapError, setBasemapError] = useState(false)
  const handlers = useRef({ onSelectVehicle, onSelectStop, onViewportChange })
  useEffect(() => {
    handlers.current = { onSelectVehicle, onSelectStop, onViewportChange }
  })

  useEffect(() => {
    if (!containerRef.current) return
    const map = new MlMap({
      container: containerRef.current,
      style: BASEMAP_STYLE,
      center: point ? [point.longitude, point.latitude] : (initialCenter ?? FINLAND_CENTER),
      zoom: initialZoom ?? (point ? 13 : 4.6),
      minZoom: 3,
      maxZoom: 18,
      interactive,
      attributionControl: false,
      // Embedded in a scrolling page: one finger scrolls the page, two move the map.
      cooperativeGestures: !fullscreenContainer && window.matchMedia('(pointer: coarse)').matches,
    })
    mapRef.current = map
    addAttribution(map, 'Transport data: Fintraffic / digitraffic.fi and HSL, CC BY 4.0')
    if (interactive) map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    if (interactive && fullscreenContainer?.current && document.fullscreenEnabled) {
      map.addControl(new FullscreenControl({ container: fullscreenContainer.current }), 'top-right')
    }
    map.on('error', (e) => {
      if (!map.isStyleLoaded()) setBasemapError(true)
      console.warn('map error', e.error?.message)
    })
    const emitViewport = () => {
      const b = map.getBounds()
      handlers.current.onViewportChange?.({ minLon: b.getWest(), minLat: b.getSouth(), maxLon: b.getEast(), maxLat: b.getNorth() }, map.getZoom())
    }
    map.on('moveend', emitViewport)

    map.on('load', () => {
      addTransitImages(map, readMapColors())
      map.addSource('lines', { type: 'geojson', data: EMPTY })
      map.addSource('alert-lines', { type: 'geojson', data: EMPTY })
      map.addSource('alert-stops', { type: 'geojson', data: EMPTY })
      map.addSource('stops', { type: 'geojson', data: EMPTY })
      map.addSource('vehicles', { type: 'geojson', data: EMPTY })
      map.addSource('point', { type: 'geojson', data: EMPTY })

      map.addLayer({
        id: 'alert-lines',
        type: 'line',
        source: 'alert-lines',
        layout: { 'line-join': 'round' },
        paint: { 'line-width': 3, 'line-opacity': 0.75 },
      })
      map.addLayer({
        id: 'lines-secondary',
        type: 'line',
        source: 'lines',
        filter: ['!=', ['get', 'primary'], true],
        layout: { 'line-join': 'round' },
        paint: { 'line-width': 1.5, 'line-dasharray': [2, 1.5] },
      })
      // Black casing under the yellow line, so the route reads on a white map.
      map.addLayer({
        id: 'lines-casing',
        type: 'line',
        source: 'lines',
        filter: ['==', ['get', 'primary'], true],
        layout: { 'line-join': 'round' },
        paint: { 'line-width': 6 },
      })
      map.addLayer({
        id: 'lines-primary',
        type: 'line',
        source: 'lines',
        filter: ['==', ['get', 'primary'], true],
        layout: { 'line-join': 'round' },
        paint: { 'line-width': 3 },
      })
      map.addLayer({
        id: 'stops',
        type: 'circle',
        source: 'stops',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2, 15, 5],
          'circle-stroke-width': 1.2,
        },
      })
      map.addLayer({
        id: 'stop-labels',
        type: 'symbol',
        source: 'stops',
        minzoom: 13,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 0.9], 'text-anchor': 'top' },
        paint: { 'text-halo-width': 1.5 },
      })
      map.addLayer({
        id: 'alert-stops',
        type: 'symbol',
        source: 'alert-stops',
        layout: { 'icon-image': 'alert', 'icon-allow-overlap': true, 'icon-ignore-placement': true },
      })
      map.addLayer({
        id: 'alert-stop-labels',
        type: 'symbol',
        source: 'alert-stops',
        minzoom: 11,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top' },
        paint: { 'text-halo-width': 1.5 },
      })
      map.addLayer({
        id: 'heading',
        type: 'symbol',
        source: 'vehicles',
        filter: ['has', 'heading'],
        minzoom: 10,
        layout: {
          'icon-image': ['get', 'headingIcon'],
          'icon-rotate': ['get', 'heading'],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      })
      map.addLayer({
        id: 'vehicles',
        type: 'symbol',
        source: 'vehicles',
        layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true },
      })
      map.addLayer({
        id: 'vehicle-labels',
        type: 'symbol',
        source: 'vehicles',
        minzoom: 12.5,
        layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top' },
        paint: { 'text-halo-width': 2 },
      })
      // The highlighted place (a stop): a yellow circle, distinct from every vehicle shape. Drawn under vehicles.
      map.addLayer(
        { id: 'point', type: 'circle', source: 'point', paint: { 'circle-radius': 7, 'circle-stroke-width': 2 } },
        'heading',
      )

      if (interactive) {
        map.on('click', 'vehicles', (e) => {
          const id = e.features?.[0]?.properties?.id as string | undefined
          if (id) handlers.current.onSelectVehicle?.(id)
        })
        for (const layer of ['stops', 'alert-stops']) {
          map.on('click', layer, (e) => {
            if (map.queryRenderedFeatures(e.point, { layers: ['vehicles'] }).length) return
            const id = e.features?.[0]?.properties?.id as string | undefined
            if (id) handlers.current.onSelectStop?.(id)
          })
        }
        map.on('click', (e) => {
          if (!map.queryRenderedFeatures(e.point, { layers: ['vehicles', 'stops', 'alert-stops'] }).length) handlers.current.onSelectVehicle?.(null)
        })
        for (const layer of ['vehicles', 'stops', 'alert-stops']) {
          map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'))
          map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''))
        }
      }
      applyTheme(map)
      setReady(true)
      emitViewport()
    })
    return () => {
      map.remove()
      mapRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Recolour in place on a theme change: the map, its position and its data stay.
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    applyTheme(map)
  }, [ready, theme])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    ;(map.getSource('vehicles') as GeoJSONSource).setData(vehicleFeatures(vehicles ?? [], derivedHeadings))
  }, [ready, vehicles, derivedHeadings])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    const sel = selectedId ?? ''
    map.setLayoutProperty('vehicles', 'icon-image', ['case', ['==', ['get', 'id'], sel], ['concat', ['get', 'mode'], '-selected'], ['get', 'icon']])
    map.setLayoutProperty('vehicles', 'symbol-sort-key', ['case', ['==', ['get', 'id'], sel], 1, 0])
  }, [ready, selectedId])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    ;(map.getSource('lines') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: (lines ?? [])
        .filter((l) => l.length > 1)
        .map((coordinates, i) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: { primary: i === 0 } })),
    })
  }, [ready, lines])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    map.setPaintProperty('lines-primary', 'line-dasharray', linesInferred ? [2, 1] : undefined)
  }, [ready, linesInferred])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    ;(map.getSource('alert-lines') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: (alertLines ?? []).map((coordinates) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: {} })),
    })
  }, [ready, alertLines])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    ;(map.getSource('stops') as GeoJSONSource).setData(stopFeatures(stops))
  }, [ready, stops])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    ;(map.getSource('alert-stops') as GeoJSONSource).setData(stopFeatures(alertStops))
  }, [ready, alertStops])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    ;(map.getSource('point') as GeoJSONSource).setData(
      point ? { type: 'Feature', geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] }, properties: {} } : EMPTY,
    )
    if (point && !interactive) map.jumpTo({ center: [point.longitude, point.latitude] })
  }, [ready, point, interactive])

  // Fit once per new set of coordinates (e.g. a route's patterns), not on every refresh.
  const fitKey = fitTo && fitTo.length ? `${fitTo.length}:${fitTo[0]}:${fitTo[fitTo.length - 1]}` : null
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map || !fitTo || !fitKey) return
    const b = fitTo.reduce((acc, c) => acc.extend(c), new LngLatBounds(fitTo[0], fitTo[0]))
    map.fitBounds(b, { padding: 40, maxZoom: 15, animate: !reducedMotion() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fitKey])

  // Bring the selected vehicle into view; with follow, keep it centred.
  const broughtIntoView = useRef<string | null>(null)
  const selected = vehicles?.find((v) => v.id === selectedId)
  const lon = selected?.longitude ?? null
  const lat = selected?.latitude ?? null
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map || lon === null || lat === null) return
    // Without follow this happens once per selection, so the user (or a chosen alert) can move the map away.
    if (!follow && broughtIntoView.current === selectedId) return
    broughtIntoView.current = selectedId
    if (!follow && map.getBounds().contains([lon, lat])) return
    const target = { center: [lon, lat] as LonLat, zoom: Math.max(map.getZoom(), follow ? 13 : 11) }
    if (reducedMotion()) map.jumpTo(target)
    else map.easeTo({ ...target, duration: follow ? 900 : 600 })
  }, [ready, selectedId, lon, lat, follow])

  return (
    <div className={cn('relative overflow-hidden bg-muted', className)}>
      <div ref={containerRef} className="h-full w-full" aria-label={label} role="region" />
      {!ready && <MapSkeleton failed={basemapError} />}
      {basemapError && (
        <div className="absolute top-2 left-12 z-10 border border-border bg-popover px-2 py-1 font-mono text-meta" role="status">
          Basemap unavailable — vehicle data is still listed.
        </div>
      )}
    </div>
  )
}
