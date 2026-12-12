import { useState } from 'react'
import type { TransitVehicle } from '@shared/domain'
import { headingFromPositions } from '@shared/geo'

type Memory = ReadonlyMap<string, { position: [number, number]; at: number; heading: number | null }>

/** Pure step: next memory and headings from the previous memory and a new poll. */
export function deriveHeadings(prev: Memory, vehicles: TransitVehicle[]) {
  const memory = new Map(prev)
  const headings = new Map<string, number>()
  for (const v of vehicles) {
    if (v.headingDegrees !== null || v.latitude === null || v.longitude === null || !v.observedAt) continue
    const next = { position: [v.longitude, v.latitude] as [number, number], at: Date.parse(v.observedAt) }
    const last = prev.get(v.id)
    let heading = last?.heading ?? null
    if (!last) memory.set(v.id, { ...next, heading: null })
    else {
      const h = headingFromPositions(last, next)
      if (h !== null) {
        heading = h
        memory.set(v.id, { ...next, heading })
      }
    }
    if (heading !== null) headings.set(v.id, heading)
  }
  return { memory: memory as Memory, headings: headings as ReadonlyMap<string, number> }
}

/**
 * Headings derived from consecutive polls for vehicles whose provider sends
 * none (Digitraffic trains, some HSL records). Derived only after a move of
 * at least 15 m, and kept until the next such move. The map draws them with a
 * hollow arrow so they are never mistaken for a provider value.
 */
export function useDerivedHeadings(vehicles: TransitVehicle[] | undefined): ReadonlyMap<string, number> {
  const [state, setState] = useState<{ source: TransitVehicle[] | undefined; memory: Memory; headings: ReadonlyMap<string, number> }>({
    source: undefined,
    memory: new Map(),
    headings: new Map(),
  })
  if (vehicles !== state.source) {
    const next = deriveHeadings(state.memory, vehicles ?? [])
    setState({ source: vehicles, ...next })
    return next.headings
  }
  return state.headings
}

export const isHslId = (id: string | null | undefined) => Boolean(id?.startsWith('hsl:'))
