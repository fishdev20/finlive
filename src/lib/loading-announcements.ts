/** What is loading now, in words, for the live region in the app frame (src/components/loading.tsx). */
import { useEffect, useId } from 'react'
import { create } from 'zustand'

/** Loads shorter than this are not announced. */
const ANNOUNCE_AFTER_MS = 400

export const useAnnouncements = create<{ labels: Record<string, string> }>(() => ({ labels: {} }))

/** Says `label` once, if loading lasts. Null says nothing. */
export function useLoadingAnnouncement(label: string | null) {
  const id = useId()
  useEffect(() => {
    if (!label) return
    const timer = setTimeout(() => useAnnouncements.setState((s) => ({ labels: { ...s.labels, [id]: label } })), ANNOUNCE_AFTER_MS)
    return () => {
      clearTimeout(timer)
      useAnnouncements.setState((s) => ({ labels: Object.fromEntries(Object.entries(s.labels).filter(([key]) => key !== id)) }))
    }
  }, [id, label])
}
