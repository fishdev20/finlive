/**
 * Theme preference: light, dark or system (the default), kept in localStorage.
 * The inline script in index.html applies the same rule before first paint, so
 * the page never flashes the wrong theme. Keep the two in step.
 */
import { useSyncExternalStore } from 'react'

export type ThemePreference = 'light' | 'dark' | 'system'
export type Theme = 'light' | 'dark'

const KEY = 'finlive-theme'
const DARK = '(prefers-color-scheme: dark)'
const listeners = new Set<() => void>()

/** Used when storage is blocked, so the choice still holds until the page is closed. */
let memory: ThemePreference = 'system'

export function getPreference(): ThemePreference {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return memory
  }
}

const resolve = (): Theme => {
  const p = getPreference()
  return p === 'system' ? (window.matchMedia(DARK).matches ? 'dark' : 'light') : p
}

/** Puts the theme on the document, then tells the subscribers (the map and the dithered canvas redraw). */
function apply() {
  const root = document.documentElement
  root.classList.toggle('dark', resolve() === 'dark')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--background').trim())
  for (const l of listeners) l()
}

export function setPreference(p: ThemePreference) {
  memory = p
  try {
    if (p === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, p)
  } catch {
    // Storage blocked: see `memory`.
  }
  apply()
}

/** Follows the system setting and changes made in other tabs. Called once at startup. */
export function initTheme() {
  apply()
  window.matchMedia(DARK).addEventListener('change', apply)
  window.addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) apply()
  })
}

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => void listeners.delete(cb)
}

export const useThemePreference = () => useSyncExternalStore(subscribe, getPreference)
export const useTheme = () => useSyncExternalStore(subscribe, resolve)
