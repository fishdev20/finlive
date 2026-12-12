import { useSyncExternalStore } from 'react'

const onResize = (cb: () => void) => {
  window.addEventListener('resize', cb)
  return () => window.removeEventListener('resize', cb)
}

/** Below Tailwind's `md` breakpoint. */
export const useIsMobile = () => useSyncExternalStore(onResize, () => !window.matchMedia('(min-width: 768px)').matches)

export const useViewportHeight = () => useSyncExternalStore(onResize, () => window.innerHeight)
