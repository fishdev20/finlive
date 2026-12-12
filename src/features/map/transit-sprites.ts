/**
 * Marker sprites for the multimodal map, drawn on a canvas at load time (no
 * sprite sheet, crisp at any DPR). Tactical Print rules:
 *
 * - Shape = mode: train square, metro square with M, tram diamond, bus circle,
 *   ferry downward triangle (hull), unknown mode hollow square with "?".
 * - Fill = what is known about delay, as on the Phase 1 rail map: ink = on
 *   time, muted = delay unknown (never drawn as on time), paper with a thick
 *   ink border = delayed, paper with a muted border = cancelled.
 * - Signal orange = selected, nothing else.
 * - Heading is a separate arrow sprite, rotated by the map; it is not drawn
 *   when the heading is unknown. A hollow arrow marks a heading FinLive derived
 *   from two consecutive positions rather than one the provider sent.
 */
import type { Map as MlMap } from 'maplibre-gl'
import type { OperationalStatus, TransportMode } from '@shared/domain'
import { COLORS } from './map-style'

export type SpriteMode = TransportMode | 'unknown'
export const SPRITE_MODES: SpriteMode[] = ['train', 'metro', 'tram', 'bus', 'ferry', 'unknown']
const STATES: Array<OperationalStatus | 'selected'> = ['on_time', 'delayed', 'unknown', 'cancelled', 'selected']

const RATIO = 2

function style(state: OperationalStatus | 'selected') {
  switch (state) {
    case 'on_time':
      return { fill: COLORS.ink, stroke: COLORS.paper, width: 1, glyph: COLORS.paper }
    case 'unknown':
      return { fill: COLORS.muted, stroke: COLORS.paper, width: 1, glyph: COLORS.paper }
    case 'delayed':
      return { fill: COLORS.paper, stroke: COLORS.ink, width: 2.5, glyph: COLORS.ink }
    case 'cancelled':
      return { fill: COLORS.paper, stroke: COLORS.muted, width: 1.5, glyph: COLORS.muted }
    case 'selected':
      return { fill: COLORS.signal, stroke: COLORS.ink, width: 2, glyph: COLORS.ink }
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

function marker(mode: SpriteMode, state: OperationalStatus | 'selected') {
  const size = state === 'selected' ? 18 : 13
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * RATIO
  const ctx = canvas.getContext('2d')!
  ctx.scale(RATIO, RATIO)
  const st = style(state)
  const unknownMode = mode === 'unknown'
  path(ctx, mode, size, st.width / 2)
  ctx.fillStyle = unknownMode ? COLORS.paper : st.fill
  ctx.fill()
  ctx.lineWidth = st.width
  ctx.strokeStyle = unknownMode ? COLORS.ink : st.stroke
  if (unknownMode) ctx.setLineDash([2, 1.5])
  ctx.stroke()
  if (mode === 'metro' || unknownMode) {
    ctx.fillStyle = unknownMode ? COLORS.ink : st.glyph
    ctx.font = `bold ${Math.round(size * 0.62)}px ui-monospace, monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(unknownMode ? '?' : 'M', size / 2, size / 2 + 0.5)
  }
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

/** An arrow at the top of a transparent square: rotating the square points the arrow. */
function arrow(derived: boolean) {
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
    ctx.fillStyle = COLORS.paper
    ctx.fill()
    ctx.lineWidth = 1.2
    ctx.strokeStyle = COLORS.ink
    ctx.stroke()
  } else {
    ctx.fillStyle = COLORS.ink
    ctx.fill()
    ctx.lineWidth = 1
    ctx.strokeStyle = COLORS.paper
    ctx.stroke()
  }
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

export const iconName = (mode: SpriteMode, state: OperationalStatus | 'selected') => `${mode}-${state}`

export function addTransitImages(map: MlMap) {
  for (const mode of SPRITE_MODES)
    for (const state of STATES) {
      const name = iconName(mode, state)
      if (!map.hasImage(name)) map.addImage(name, marker(mode, state), { pixelRatio: RATIO })
    }
  if (!map.hasImage('heading')) map.addImage('heading', arrow(false), { pixelRatio: RATIO })
  if (!map.hasImage('heading-derived')) map.addImage('heading-derived', arrow(true), { pixelRatio: RATIO })
}
