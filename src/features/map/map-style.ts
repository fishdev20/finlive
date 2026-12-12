/**
 * Tactical Print treatment for the OpenFreeMap Positron basemap, plus the
 * square marker sprites used for trains.
 */
import type { Map as MlMap } from 'maplibre-gl'

export const BASEMAP_STYLE = 'https://tiles.openfreemap.org/styles/positron'
export const FINLAND_CENTER: [number, number] = [25.5, 63.2]

export const COLORS = {
  paper: '#f2f0e7',
  surface: '#e7e5dc',
  ink: '#171717',
  muted: '#77776f',
  signal: '#ff4d00',
  water: '#d9d7cd',
  road: '#e2dfd3',
} as const

const safe = (fn: () => void) => {
  try {
    fn()
  } catch {
    // Layer or property not present in this style version: ignore.
  }
}

/** Recolours Positron toward paper and ink, and brings rail lines forward. */
export function paperize(map: MlMap) {
  for (const layer of map.getStyle().layers ?? []) {
    const id = layer.id
    if (layer.type === 'background') safe(() => map.setPaintProperty(id, 'background-color', COLORS.paper))
    else if (id === 'water') safe(() => map.setPaintProperty(id, 'fill-color', COLORS.water))
    else if (id === 'waterway') safe(() => map.setPaintProperty(id, 'line-color', COLORS.water))
    else if (layer.type === 'fill' && /park|landcover|landuse|aeroway/.test(id)) safe(() => map.setPaintProperty(id, 'fill-color', COLORS.surface))
    else if (layer.type === 'fill' && id === 'building') safe(() => map.setPaintProperty(id, 'fill-color', '#dedbd0'))
    else if (layer.type === 'line' && /highway|road|tunnel|bridge|aeroway/.test(id)) safe(() => map.setPaintProperty(id, 'line-color', COLORS.road))
    else if (layer.type === 'line' && /^railway(_transit|_service)?$/.test(id)) {
      safe(() => {
        map.setPaintProperty(id, 'line-color', COLORS.muted)
        map.setPaintProperty(id, 'line-width', ['interpolate', ['linear'], ['zoom'], 5, 0.6, 10, 1.2, 16, 2.5])
        map.setLayerZoomRange(id, 5, 24)
      })
    } else if (layer.type === 'line' && /^railway.*dashline$/.test(id)) safe(() => map.setLayoutProperty(id, 'visibility', 'none'))
    else if (layer.type === 'line' && /boundary/.test(id)) safe(() => map.setPaintProperty(id, 'line-color', COLORS.muted))
    else if (layer.type === 'symbol') {
      safe(() => {
        map.setPaintProperty(id, 'text-color', /label_(city|country|state)/.test(id) ? COLORS.ink : COLORS.muted)
        map.setPaintProperty(id, 'text-halo-color', COLORS.paper)
        map.setPaintProperty(id, 'text-halo-blur', 0)
      })
    }
  }
}

/** Square sprites drawn into ImageData: crisp at any DPR, no sprite sheet needed. */
function square(size: number, fill: string | null, border: string, borderWidth: number) {
  const px = size
  const data = new Uint8ClampedArray(px * px * 4)
  const rgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
  const f = fill ? rgb(fill) : null
  const b = rgb(border)
  for (let y = 0; y < px; y++) {
    for (let x = 0; x < px; x++) {
      const edge = x < borderWidth || y < borderWidth || x >= px - borderWidth || y >= px - borderWidth
      const c = edge ? b : f
      const o = (y * px + x) * 4
      if (!c) continue
      data[o] = c[0]!
      data[o + 1] = c[1]!
      data[o + 2] = c[2]!
      data[o + 3] = 255
    }
  }
  return { width: px, height: px, data }
}

export const MARKER_IMAGES = {
  'train-on_time': () => square(12, COLORS.ink, COLORS.paper, 1),
  'train-delayed': () => square(12, COLORS.paper, COLORS.ink, 3),
  'train-unknown': () => square(12, COLORS.muted, COLORS.paper, 1),
  'train-cancelled': () => square(12, COLORS.paper, COLORS.muted, 2),
  'train-selected': () => square(18, COLORS.signal, COLORS.ink, 2),
} as const

export function addMarkerImages(map: MlMap) {
  const ratio = 2
  for (const [name, make] of Object.entries(MARKER_IMAGES)) {
    if (map.hasImage(name)) continue
    const img = make()
    // Upscale ×2 for HiDPI crispness.
    const big = new Uint8ClampedArray(img.width * ratio * img.height * ratio * 4)
    for (let y = 0; y < img.height * ratio; y++)
      for (let x = 0; x < img.width * ratio; x++) {
        const s = (Math.floor(y / ratio) * img.width + Math.floor(x / ratio)) * 4
        const d = (y * img.width * ratio + x) * 4
        big.set(img.data.subarray(s, s + 4), d)
      }
    map.addImage(name, { width: img.width * ratio, height: img.height * ratio, data: big }, { pixelRatio: ratio })
  }
}
