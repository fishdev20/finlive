import { useEffect, type RefObject } from 'react'

/**
 * Makes a scroll container reachable with Tab while its content overflows, so it
 * can be scrolled with the arrow keys. Chrome and Firefox do this themselves,
 * Safari does not. No extra Tab stop when everything fits.
 */
export function useScrollFocus(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      if (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight) el.tabIndex = 0
      else el.removeAttribute('tabindex')
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [ref])
}
