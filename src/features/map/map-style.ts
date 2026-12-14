/**
 * Industrial treatment for the OpenFreeMap Positron basemap, plus the square
 * marker sprites used for trains. Colours come from the tokens in global.css;
 * MapLibre cannot resolve CSS variables, so they are read when the map loads
 * and again when the theme changes.
 */
import type { Map as MlMap } from 'maplibre-gl'

export const BASEMAP_STYLE = 'https://tiles.openfreemap.org/styles/positron'
export const FINLAND_CENTER: [number, number] = [25.5, 63.2]

const TOKENS = {
  land: '--map-land',
  area: '--map-area',
  water: '--map-water',
  road: '--map-road',
  building: '--map-building',
  line: '--map-line',
  label: '--map-label',
  ink: '--foreground',
  unknown: '--status-unknown',
  delayed: '--status-delayed',
  cancelled: '--status-cancelled',
  /** Yellow marks the selection and its route, nothing else. It always has a black edge, because yellow on white is 1.4:1. */
  selected: '--primary',
  selectedEdge: '--primary-foreground',
} as const

export type MapColors = Record<keyof typeof TOKENS, string>

export function readMapColors(): MapColors {
  const css = getComputedStyle(document.documentElement)
  return Object.fromEntries(Object.entries(TOKENS).map(([k, v]) => [k, css.getPropertyValue(v).trim()])) as MapColors
}

const safe = (fn: () => void) => {
  try {
    fn()
  } catch {
    // Layer or property not present in this style version: ignore.
  }
}

/** Layers FinLive adds on top of the basemap. They have their own paint, set by the map components. */
const OWN_SOURCES = new Set(['stations', 'route', 'trains', 'point', 'lines', 'stops', 'vehicles', 'alert-lines', 'alert-stops'])

/** Recolours Positron for the current theme, and brings rail lines forward. Safe to call again on a theme change. */
export function themeBasemap(map: MlMap, c: MapColors) {
  for (const layer of map.getStyle().layers ?? []) {
    const id = layer.id
    if ('source' in layer && OWN_SOURCES.has(layer.source as string)) continue
    if (layer.type === 'background') safe(() => map.setPaintProperty(id, 'background-color', c.land))
    else if (id === 'water') safe(() => map.setPaintProperty(id, 'fill-color', c.water))
    else if (id === 'waterway') safe(() => map.setPaintProperty(id, 'line-color', c.water))
    else if (layer.type === 'fill' && /park|landcover|landuse|aeroway/.test(id)) safe(() => map.setPaintProperty(id, 'fill-color', c.area))
    else if (layer.type === 'fill' && id === 'building')
      safe(() => {
        map.setPaintProperty(id, 'fill-color', c.building)
        map.setPaintProperty(id, 'fill-outline-color', c.road)
      })
    else if (layer.type === 'fill') safe(() => map.setPaintProperty(id, 'fill-color', c.land))
    else if (layer.type === 'line' && /highway|road|tunnel|bridge|aeroway/.test(id)) safe(() => map.setPaintProperty(id, 'line-color', c.road))
    else if (layer.type === 'line' && /^railway(_transit|_service)?$/.test(id)) {
      safe(() => {
        map.setPaintProperty(id, 'line-color', c.line)
        map.setPaintProperty(id, 'line-width', ['interpolate', ['linear'], ['zoom'], 5, 0.6, 10, 1.2, 16, 2.5])
        map.setLayerZoomRange(id, 5, 24)
      })
    } else if (layer.type === 'line' && /^railway.*dashline$/.test(id)) safe(() => map.setLayoutProperty(id, 'visibility', 'none'))
    else if (layer.type === 'line' && /boundary/.test(id)) safe(() => map.setPaintProperty(id, 'line-color', c.line))
    else if (layer.type === 'symbol') {
      safe(() => {
        map.setPaintProperty(id, 'text-color', /label_(city|country|state)/.test(id) ? c.ink : c.label)
        map.setPaintProperty(id, 'text-halo-color', c.land)
        map.setPaintProperty(id, 'text-halo-blur', 0)
      })
    }
  }
}

/** Adds a sprite, or redraws it in place after a theme change (same size, so MapLibre accepts the update). */
export function putImage(map: MlMap, name: string, image: ImageData, pixelRatio: number) {
  if (map.hasImage(name)) map.updateImage(name, image)
  else map.addImage(name, image, { pixelRatio })
}

const RATIO = 2

/** Square sprites drawn at load time: crisp at any DPR, no sprite sheet needed. */
function square(size: number, fill: string, border: string, borderWidth: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * RATIO
  const ctx = canvas.getContext('2d')!
  ctx.scale(RATIO, RATIO)
  ctx.fillStyle = border
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = fill
  ctx.fillRect(borderWidth, borderWidth, size - 2 * borderWidth, size - 2 * borderWidth)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

/** Fill pattern carries the status as well as colour: solid, thick hollow, grey, thin hollow. */
export function addMarkerImages(map: MlMap, c: MapColors) {
  const put = (name: string, image: ImageData) => putImage(map, name, image, RATIO)
  put('train-on_time', square(12, c.ink, c.land, 1))
  put('train-delayed', square(12, c.land, c.delayed, 3))
  put('train-unknown', square(12, c.unknown, c.land, 1))
  put('train-cancelled', square(12, c.land, c.cancelled, 1.5))
  put('train-selected', square(18, c.selected, c.selectedEdge, 2))
}
