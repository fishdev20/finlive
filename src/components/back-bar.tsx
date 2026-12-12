import type { MouseEvent } from 'react'
import { Link, useCanGoBack, useMatches, useRouter } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    /** The list a detail page belongs to. Pages that set it get the back bar. */
    parent?: '/transport' | '/transport/trains' | '/routes'
  }
}

/**
 * Strip with a back link above detail pages. It returns to the previous page inside the app, with its filters.
 * Opened from outside, there is no such page, so it goes to the parent list.
 */
export function BackBar() {
  const parent = useMatches({ select: (matches) => matches.at(-1)?.staticData.parent })
  const canGoBack = useCanGoBack()
  const router = useRouter()
  if (!parent) return null

  const goBack = (e: MouseEvent) => {
    // Ctrl, Cmd, Shift and Alt clicks keep their browser meaning and open the parent list.
    if (!canGoBack || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    router.history.back()
  }
  return (
    <nav aria-label="Back" className="border-b border-border">
      <Link to={parent} onClick={goBack} className={buttonVariants({ variant: 'ghost', className: 'h-10 px-4 sm:px-8 focus-visible:-outline-offset-2' })}>
        <ArrowLeft /> Back
      </Link>
    </nav>
  )
}
