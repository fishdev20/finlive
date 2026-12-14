/**
 * Accessible loading: the announcer in the app frame, and the region that
 * wraps placeholders. Rules: docs/LOADING_STATES.md.
 */
import type { ReactNode } from 'react'
import { useAnnouncements, useLoadingAnnouncement } from '@/lib/loading-announcements'

/**
 * The one live region for loading. It is mounted with the app, because a region
 * inserted together with its text is often not read out. Only additions are
 * spoken, so a part that finishes does not repeat the others.
 */
export function LoadingAnnouncer() {
  const labels = useAnnouncements((s) => s.labels)
  return (
    <div role="status" aria-live="polite" aria-atomic="false" aria-relevant="additions" data-testid="loading-announcer" className="sr-only">
      {[...new Set(Object.values(labels))].map((label) => (
        <p key={label}>{label}</p>
      ))}
    </div>
  )
}

/** Wraps placeholders: hides them from assistive technology and says `label` instead. A null label only hides them. */
export function LoadingRegion({ label, className, children }: { label: string | null; className?: string; children: ReactNode }) {
  useLoadingAnnouncement(label)
  return (
    <div data-slot="loading-region" aria-busy="true" className={className}>
      {/* Not announced here, even inside a live region: the announcer does it. */}
      {label && (
        <span aria-live="off" className="sr-only">
          {label}
        </span>
      )}
      {/* Inert as well, because an overflowing table makes itself focusable. */}
      <div aria-hidden inert className="contents">
        {children}
      </div>
    </div>
  )
}
