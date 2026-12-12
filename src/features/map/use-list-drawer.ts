import { useState, type CSSProperties } from 'react'
import { useIsMobile, useViewportHeight } from '@/lib/use-viewport'

/** Lowest position: the handle and the title row. */
const PEEK = 68
/** Site header (3rem + rule) plus a strip of map, so the handle is always reachable. */
const TOP_GAP = 60

export interface ListDrawer {
  mobile: boolean
  /** The details drawer is open on top of the list. */
  covered: boolean
  snapPoints: number[]
  snapPoint: number
  onSnapPointChange: (point: unknown) => void
}

/**
 * Drawer position for the list. `open` is the same state as the wide-screen
 * sidebar; closed means lowered to its title on small screens, never gone.
 */
export function useListDrawer(open: boolean, setOpen: (open: boolean) => void, detailsOpen: boolean) {
  const mobile = useIsMobile()
  const height = useViewportHeight()
  const [tall, setTall] = useState(false)
  const half = Math.round(height / 2)
  const full = Math.max(half + 1, height - TOP_GAP)
  // Opening details lowers a fully raised list, so the map shows what was selected.
  const snapPoint = !open ? PEEK : tall && !detailsOpen ? full : half
  const list: ListDrawer = {
    mobile,
    covered: detailsOpen,
    snapPoints: [PEEK, half, full],
    snapPoint,
    onSnapPointChange: (p) => {
      setOpen(p !== PEEK && p !== null)
      setTall(p === full)
    },
  }
  /** Space the map leaves free at the bottom, so its controls are never under a drawer. */
  const style = { '--drawer-space': `${open || detailsOpen ? half : PEEK}px` } as CSSProperties
  return { list, style }
}
