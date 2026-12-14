import { useEffect, useRef, useState } from 'react'
import { FullscreenControl, Map as MlMap, NavigationControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre 6 resolves its worker relative to its own module, which bundling breaks; ship it as an asset.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { Station, Vehicle } from '@shared/domain'
import { vehiclesToGeoJSON } from '@shared/geo'
import { cn } from '@/lib/utils'
import { useTheme } from '@/lib/theme'
import { MapSkeleton } from '@/components/skeletons'
import { addAttribution } from './attribution'
import { BASEMAP_STYLE, FINLAND_CENTER, addMarkerImages, readMapColors, themeBasemap } from './map-style'

export interface RailMapProps {
  vehicles?: Vehicle[]
  stations?: Station[]
  showStations?: boolean
  selectedId?: string | null
  /** Selected route as [lon, lat] pairs (station to station). */
  route?: [number, number][] | null
  /** Single point for small maps (train/station pages). */
  point?: { longitude: number; latitude: number } | null
  onSelectVehicle?: (id: string | null) => void
  onSelectStation?: (code: string) => void
  interactive?: boolean
  /** Element to take full screen (e.g. map plus sidebar). Adds a fullscreen control when set. */
  fullscreenContainer?: React.RefObject<HTMLElement | null>
  initialZoom?: number
  className?: string
}

setWorkerUrl(workerUrl)

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
/** Every colour on the map, for the current theme: basemap, sprites and FinLive's own layers. */
function applyTheme(map: MlMap) {
  const c = readMapColors()
  themeBasemap(map, c)
  addMarkerImages(map, c)
  map.setPaintProperty('stations', 'circle-color', c.land)
  map.setPaintProperty('stations', 'circle-stroke-color', c.ink)
  map.setPaintProperty('route-casing', 'line-color', c.selectedEdge)
  map.setPaintProperty('route', 'line-color', c.selected)
  for (const id of ['station-labels', 'train-labels']) {
    map.setPaintProperty(id, 'text-color', c.ink)
    map.setPaintProperty(id, 'text-halo-color', c.land)
  }
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function stationsGeoJSON(stations: Station[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: stations.map((s) => ({
      type: 'Feature',
      id: s.code,
      geometry: { type: 'Point', coordinates: [s.longitude, s.latitude] },
      properties: { code: s.code, name: s.name.replace(/ asema$/, '') },
    })),
  }
}

export function RailMap({
  vehicles,
  stations,
  showStations = true,
  selectedId = null,
  route = null,
  point = null,
  onSelectVehicle,
  onSelectStation,
  interactive = true,
  fullscreenContainer,
  initialZoom,
  className,
}: RailMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MlMap | null>(null)
  const [ready, setReady] = useState(false)
  const theme = useTheme()
  const [basemapError, setBasemapError] = useState(false)
  // Latest callbacks without re-binding map events.
  const handlers = useRef({ onSelectVehicle, onSelectStation })
  useEffect(() => {
    handlers.current = { onSelectVehicle, onSelectStation }
  })

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current) return
    const map = new MlMap({
      container: containerRef.current,
      style: BASEMAP_STYLE,
      center: point ? [point.longitude, point.latitude] : FINLAND_CENTER,
      zoom: initialZoom ?? (point ? 9 : 4.6),
      minZoom: 3,
      maxZoom: 17,
      interactive,
      attributionControl: false,
      // Embedded in a scrolling page: one finger scrolls the page, two move the map.
      cooperativeGestures: !fullscreenContainer && window.matchMedia('(pointer: coarse)').matches,
    })
    mapRef.current = map
    addAttribution(map, 'Rail data and track geometry: Fintraffic / digitraffic.fi, CC BY 4.0')
    if (interactive) map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    if (interactive && fullscreenContainer?.current && document.fullscreenEnabled) {
      map.addControl(new FullscreenControl({ container: fullscreenContainer.current }), 'top-right')
    }

    map.on('error', (e) => {
      // Style/tile failures: keep data layers if possible, but tell the user.
      if (!map.isStyleLoaded()) setBasemapError(true)
      console.warn('map error', e.error?.message)
    })

    map.on('load', () => {
      addMarkerImages(map, readMapColors())
      map.addSource('stations', { type: 'geojson', data: EMPTY })
      map.addSource('route', { type: 'geojson', data: EMPTY })
      map.addSource('trains', { type: 'geojson', data: EMPTY, promoteId: 'id' })
      map.addSource('point', { type: 'geojson', data: EMPTY })

      map.addLayer({
        id: 'stations',
        type: 'circle',
        source: 'stations',
        minzoom: 5.5,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 1.5, 12, 4],
          'circle-stroke-width': 1,
        },
      })
      map.addLayer({
        id: 'station-labels',
        type: 'symbol',
        source: 'stations',
        minzoom: 9,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
          'text-offset': [0, 0.9],
          'text-anchor': 'top',
        },
        paint: { 'text-halo-width': 1.5 },
      })
      // Black casing under the yellow line, so the route reads on a white map.
      map.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        layout: { 'line-join': 'miter', 'line-cap': 'butt' },
        paint: { 'line-width': 5 },
      })
      map.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        layout: { 'line-join': 'miter', 'line-cap': 'butt' },
        paint: { 'line-width': 2.5, 'line-dasharray': [3, 1] },
      })
      map.addLayer({
        id: 'trains',
        type: 'symbol',
        source: 'trains',
        layout: {
          'icon-image': ['concat', 'train-', ['get', 'status']],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-sort-key': 0,
        },
      })
      map.addLayer({
        id: 'train-labels',
        type: 'symbol',
        source: 'trains',
        minzoom: 8,
        layout: {
          'text-field': ['concat', ['coalesce', ['get', 'trainType'], ''], ' ', ['get', 'vehicleNumber']],
          'text-font': ['Noto Sans Bold'],
          'text-size': 11,
          'text-offset': [0, 1.1],
          'text-anchor': 'top',
        },
        paint: { 'text-halo-width': 2 },
      })
      map.addLayer({
        id: 'point',
        type: 'symbol',
        source: 'point',
        layout: { 'icon-image': 'train-selected', 'icon-allow-overlap': true },
      })

      if (interactive) {
        map.on('click', 'trains', (e) => {
          const id = e.features?.[0]?.properties?.id as string | undefined
          if (id) handlers.current.onSelectVehicle?.(id)
        })
        map.on('click', 'stations', (e) => {
          if (map.queryRenderedFeatures(e.point, { layers: ['trains'] }).length) return
          const code = e.features?.[0]?.properties?.code as string | undefined
          if (code) handlers.current.onSelectStation?.(code)
        })
        map.on('click', (e) => {
          if (!map.queryRenderedFeatures(e.point, { layers: ['trains', 'stations'] }).length) handlers.current.onSelectVehicle?.(null)
        })
        for (const layer of ['trains', 'stations']) {
          map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'))
          map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''))
        }
      }
      applyTheme(map)
      setReady(true)
    })

    return () => {
      map.remove()
      mapRef.current = null
    }
    // The map is created once; data flows in through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Recolour in place on a theme change: the map, its position and its data stay.
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    applyTheme(map)
  }, [ready, theme])

  // Update sources in place on every refresh — never recreate the map.
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    ;(map.getSource('trains') as GeoJSONSource).setData(vehiclesToGeoJSON(vehicles ?? []) as GeoJSON.FeatureCollection)
  }, [ready, vehicles])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    ;(map.getSource('stations') as GeoJSONSource).setData(stations && showStations ? stationsGeoJSON(stations) : EMPTY)
  }, [ready, stations, showStations])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    map.setLayoutProperty('trains', 'icon-image', ['case', ['==', ['get', 'id'], selectedId ?? ''], 'train-selected', ['concat', 'train-', ['get', 'status']]])
    map.setLayoutProperty('trains', 'symbol-sort-key', ['case', ['==', ['get', 'id'], selectedId ?? ''], 1, 0])
  }, [ready, selectedId])

  // Follow the selected train.
  const selected = vehicles?.find((v) => v.id === selectedId)
  const selectedLon = selected?.longitude
  const selectedLat = selected?.latitude
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map || selectedLon === undefined || selectedLat === undefined) return
    const bounds = map.getBounds()
    if (bounds.contains([selectedLon, selectedLat])) return
    const target = { center: [selectedLon, selectedLat] as [number, number], zoom: Math.max(map.getZoom(), 7) }
    if (reducedMotion()) map.jumpTo(target)
    else map.easeTo({ ...target, duration: 600 })
  }, [ready, selectedId, selectedLon, selectedLat])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    ;(map.getSource('route') as GeoJSONSource).setData(
      route && route.length > 1 ? { type: 'Feature', geometry: { type: 'LineString', coordinates: route }, properties: {} } : EMPTY,
    )
  }, [ready, route])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    ;(map.getSource('point') as GeoJSONSource).setData(
      point ? { type: 'Feature', geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] }, properties: {} } : EMPTY,
    )
    if (point && !interactive) map.jumpTo({ center: [point.longitude, point.latitude] })
  }, [ready, point, interactive])

  return (
    <div className={cn('relative overflow-hidden bg-muted', className)}>
      {/* maplibre-gl.css sets the container to position: relative, so size it explicitly. */}
      <div ref={containerRef} className="h-full w-full" aria-label="Railway map" role="region" />
      {!ready && <MapSkeleton failed={basemapError} />}
      {basemapError && (
        <div className="absolute top-2 left-12 z-10 border border-border bg-popover px-2 py-1 font-mono text-meta" role="status">
          Basemap unavailable — train data still listed in the sidebar.
        </div>
      )}
    </div>
  )
}
