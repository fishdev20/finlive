import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { useTheme } from '@/lib/theme'

/**
 * Procedural railway scene, ordered-dithered (4×4 Bayer) to the two theme colours:
 * black on white by day, a night scene in the dark theme.
 * The scene is painted in greyscale on an offscreen canvas, then thresholded,
 * so the output is a true print-style dither rather than a gradient.
 */

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)

/** A CSS colour as RGB bytes, resolved by the canvas itself. */
function rgb(color: string) {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 1, 1)
  return ctx.getImageData(0, 0, 1, 1).data
}

function paintScene(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const horizon = Math.round(h * 0.46)
  const vx = w * 0.62 // vanishing point x
  const g = (l: number) => `rgb(${l * 255},${l * 255},${l * 255})`

  // Sky: light at top, hazier toward the horizon.
  const sky = ctx.createLinearGradient(0, 0, 0, horizon)
  sky.addColorStop(0, g(0.93))
  sky.addColorStop(1, g(0.66))
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, horizon)

  // Low sun disc behind haze.
  const sun = ctx.createRadialGradient(w * 0.2, horizon * 0.62, 0, w * 0.2, horizon * 0.62, h * 0.32)
  sun.addColorStop(0, g(1))
  sun.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = sun
  ctx.fillRect(0, 0, w, horizon)

  // Treeline silhouette (deterministic noise).
  ctx.fillStyle = g(0.24)
  ctx.beginPath()
  ctx.moveTo(0, horizon)
  for (let x = 0; x <= w; x += 2) {
    const n = Math.sin(x * 0.11) * 3 + Math.sin(x * 0.37 + 1.3) * 2 + Math.sin(x * 0.9) * 1.2
    const spruce = (x % 9 < 3 ? 4 : 0) * (0.6 + 0.4 * Math.sin(x * 0.05))
    ctx.lineTo(x, horizon - 7 - n - spruce)
  }
  ctx.lineTo(w, horizon)
  ctx.closePath()
  ctx.fill()

  // Ground: snowy field, darker toward the viewer.
  const ground = ctx.createLinearGradient(0, horizon, 0, h)
  ground.addColorStop(0, g(0.72))
  ground.addColorStop(1, g(0.5))
  ctx.fillStyle = ground
  ctx.fillRect(0, horizon, w, h - horizon)

  // Ballast bed (trapezoid toward the vanishing point).
  const bedNear = w * 0.52
  ctx.fillStyle = g(0.36)
  ctx.beginPath()
  ctx.moveTo(vx - 2, horizon)
  ctx.lineTo(vx + 2, horizon)
  ctx.lineTo(vx + bedNear * 0.62, h)
  ctx.lineTo(vx - bedNear * 1.05, h)
  ctx.closePath()
  ctx.fill()

  // Sleepers: perspective spacing (1/z).
  for (let i = 1; i < 60; i++) {
    const t = 1 / (1 + i * 0.12) // 1 near → 0 far
    const y = horizon + (h - horizon) * t
    const half = bedNear * 0.72 * t
    ctx.fillStyle = g(0.14)
    ctx.fillRect(vx - half * 1.25, y, half * 2.1, Math.max(1, 5 * t))
  }

  // Rails: bright steel converging.
  ctx.strokeStyle = g(1)
  for (const [nearX, width] of [
    [vx - bedNear * 0.55, 3],
    [vx + bedNear * 0.22, 3],
  ] as const) {
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(vx, horizon)
    ctx.lineTo(nearX, h)
    ctx.stroke()
  }

  // Catenary masts on the left, receding.
  ctx.fillStyle = g(0.1)
  ctx.strokeStyle = g(0.1)
  for (let i = 0; i < 9; i++) {
    const t = 1 / (1 + i * 0.55)
    const base = horizon + (h - horizon) * t
    const x = vx - w * 0.62 * t - 6 * t
    const height = h * 0.95 * t
    ctx.fillRect(x, base - height, Math.max(1, 6 * t), height)
    ctx.fillRect(x, base - height, Math.max(2, 70 * t), Math.max(1, 3 * t)) // cantilever arm
  }
  // Contact wire.
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(vx, horizon - 14)
  ctx.lineTo(vx - w * 0.5, horizon - h * 0.95 + (h - horizon) + 20)
  ctx.stroke()

  // Approaching train front.
  const tt = 0.2
  const ty = horizon + (h - horizon) * tt
  const tw = w * 0.1
  const th = h * 0.2
  const tx = vx - tw * 0.55
  ctx.fillStyle = g(0.08)
  ctx.fillRect(tx, ty - th, tw, th)
  ctx.fillStyle = g(0.55) // windscreen
  ctx.fillRect(tx + tw * 0.12, ty - th * 0.86, tw * 0.76, th * 0.28)
  ctx.fillStyle = g(1) // headlights
  ctx.fillRect(tx + tw * 0.1, ty - th * 0.3, tw * 0.14, th * 0.08)
  ctx.fillRect(tx + tw * 0.76, ty - th * 0.3, tw * 0.14, th * 0.08)
}

function dither(src: ImageData, scale: number, out: CanvasRenderingContext2D, night: boolean) {
  const css = getComputedStyle(document.documentElement)
  const background = rgb(css.getPropertyValue('--background'))
  const foreground = rgb(css.getPropertyValue('--foreground'))
  const [light, dark] = night ? [foreground, background] : [background, foreground]
  const { width: w, height: h, data } = src
  const img = out.createImageData(w * scale, h * scale)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const lum = (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255
      // At night the mid-tones sink; rails and headlights stay lit.
      const c = (night ? lum ** 4 : lum) > BAYER4[(y % 4) * 4 + (x % 4)]! ? light : dark
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const o = ((y * scale + dy) * w * scale + (x * scale + dx)) * 4
          img.data[o] = c[0]!
          img.data[o + 1] = c[1]!
          img.data[o + 2] = c[2]!
          img.data[o + 3] = 255
        }
      }
    }
  }
  out.putImageData(img, 0, 0)
}

export function DitherRail({ className, width = 320, height = 200 }: { className?: string; width?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const theme = useTheme()

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const scratch = document.createElement('canvas')
    scratch.width = width
    scratch.height = height
    const sctx = scratch.getContext('2d', { willReadFrequently: true })
    const ctx = canvas.getContext('2d')
    if (!sctx || !ctx) return
    paintScene(sctx, width, height)
    dither(sctx.getImageData(0, 0, width, height), 2, ctx, theme === 'dark')
  }, [width, height, theme])

  return (
    <div className={cn('relative overflow-hidden border border-border bg-background', className)}>
      <canvas
        ref={ref}
        width={width * 2}
        height={height * 2}
        role="img"
        aria-label="Dithered illustration: a railway line with overhead masts and an approaching train"
        className="block h-full w-full object-cover [image-rendering:pixelated]"
      />
      {/* Signal lamp: the one yellow pixel in the scene. */}
      <span aria-hidden className="absolute top-[38%] left-[12%] size-2 border border-primary-foreground bg-primary" />
      <span className="absolute bottom-2 left-2 bg-background px-1 font-mono text-meta uppercase tracking-wider">Fig. 1 — Main line under catenary</span>
    </div>
  )
}
