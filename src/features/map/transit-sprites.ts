/**
 * Marker sprites for the multimodal map, drawn on a canvas at load time (no
 * sprite sheet, crisp at any DPR) and redrawn when the theme changes. Rules:
 *
 * - Shape = mode: train square, metro square with M, tram diamond, bus circle,
 *   ferry downward triangle (hull), unknown mode hollow square with "?".
 * - Fill = what is known about delay, as on the rail map: solid = on time,
 *   grey = delay unknown (never drawn as on time), hollow with a thick border in
 *   the delay colour = delayed, hollow with a thin border = cancelled.
 * - Yellow = selected, nothing else.
 * - Heading is a separate arrow sprite, rotated by the map; it is not drawn
 *   when the heading is unknown. A hollow arrow marks a heading FinLive derived
 *   from two consecutive positions rather than one the provider sent.
 */
import type { Map as MlMap } from 'maplibre-gl'
import type { OperationalStatus, TransportMode } from '@shared/domain'
import { putImage, type MapColors } from './map-style'

export type SpriteMode = TransportMode | 'unknown'
export const SPRITE_MODES: SpriteMode[] = ['train', 'metro', 'tram', 'bus', 'ferry', 'unknown']
const STATES: Array<OperationalStatus | 'selected'> = ['on_time', 'delayed', 'unknown', 'cancelled', 'selected']

const RATIO = 2

function style(state: OperationalStatus | 'selected', c: MapColors) {
  switch (state) {
    case 'on_time':
      return { fill: c.ink, stroke: c.land, width: 1, glyph: c.land }
    case 'unknown':
      return { fill: c.unknown, stroke: c.land, width: 1, glyph: c.land }
    case 'delayed':
      return { fill: c.land, stroke: c.delayed, width: 2.5, glyph: c.delayed }
    case 'cancelled':
      return { fill: c.land, stroke: c.cancelled, width: 1.5, glyph: c.cancelled }
    case 'selected':
      return { fill: c.selected, stroke: c.selectedEdge, width: 2, glyph: c.selectedEdge }
  }
}

function path(ctx: CanvasRenderingContext2D, mode: SpriteMode, s: number, inset: number) {
  const a = inset
  const b = s - inset
  const c = s / 2
  ctx.beginPath()
  switch (mode) {
    case 'bus':
      ctx.arc(c, c, c - inset, 0, Math.PI * 2)
      break
    case 'tram':
      ctx.moveTo(c, a)
      ctx.lineTo(b, c)
      ctx.lineTo(c, b)
      ctx.lineTo(a, c)
      ctx.closePath()
      break
    case 'ferry':
      ctx.moveTo(a, a + 1)
      ctx.lineTo(b, a + 1)
      ctx.lineTo(c, b)
      ctx.closePath()
      break
    default:
      ctx.rect(a, a, b - a, b - a)
  }
}

/** One marker sprite. Exported for the design-system showcase, which draws the same images. */
export function marker(mode: SpriteMode, state: OperationalStatus | 'selected', c: MapColors) {
  const size = state === 'selected' ? 18 : 13
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * RATIO
  const ctx = canvas.getContext('2d')!
  ctx.scale(RATIO, RATIO)
  const st = style(state, c)
  const unknownMode = mode === 'unknown'
  path(ctx, mode, size, st.width / 2)
  ctx.fillStyle = unknownMode && state !== 'selected' ? c.land : st.fill
  ctx.fill()
  ctx.lineWidth = st.width
  ctx.strokeStyle = unknownMode && state !== 'selected' ? c.ink : st.stroke
  if (unknownMode) ctx.setLineDash([2, 1.5])
  ctx.stroke()
  if (mode === 'metro' || unknownMode) {
    ctx.fillStyle = unknownMode && state !== 'selected' ? c.ink : st.glyph
    ctx.font = `bold ${Math.round(size * 0.62)}px ui-monospace, monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(unknownMode ? '?' : 'M', size / 2, size / 2 + 0.5)
  }
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

/** An arrow at the top of a transparent square: rotating the square points the arrow. */
function arrow(derived: boolean, c: MapColors) {
  const size = 30
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * RATIO
  const ctx = canvas.getContext('2d')!
  ctx.scale(RATIO, RATIO)
  ctx.beginPath()
  ctx.moveTo(size / 2, 1)
  ctx.lineTo(size / 2 + 4.5, 8)
  ctx.lineTo(size / 2 - 4.5, 8)
  ctx.closePath()
  if (derived) {
    ctx.fillStyle = c.land
    ctx.fill()
    ctx.lineWidth = 1.2
    ctx.strokeStyle = c.ink
    ctx.stroke()
  } else {
    ctx.fillStyle = c.ink
    ctx.fill()
    ctx.lineWidth = 1
    ctx.strokeStyle = c.land
    ctx.stroke()
  }
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

/** A stop named by a service alert: an upward triangle with "!", a shape no vehicle uses. */
function alertMarker(c: MapColors) {
  const size = 19
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * RATIO
  const ctx = canvas.getContext('2d')!
  ctx.scale(RATIO, RATIO)
  ctx.beginPath()
  ctx.moveTo(size / 2, 1.5)
  ctx.lineTo(size - 1, size - 2)
  ctx.lineTo(1, size - 2)
  ctx.closePath()
  ctx.fillStyle = c.land
  ctx.fill()
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.strokeStyle = c.delayed
  ctx.stroke()
  ctx.fillStyle = c.ink
  ctx.font = 'bold 11px ui-monospace, monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('!', size / 2, size * 0.62)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

export const iconName = (mode: SpriteMode, state: OperationalStatus | 'selected') => `${mode}-${state}`

export function addTransitImages(map: MlMap, c: MapColors) {
  for (const mode of SPRITE_MODES) for (const state of STATES) putImage(map, iconName(mode, state), marker(mode, state, c), RATIO)
  putImage(map, 'alert', alertMarker(c), RATIO)
  putImage(map, 'heading', arrow(false, c), RATIO)
  putImage(map, 'heading-derived', arrow(true, c), RATIO)
}
