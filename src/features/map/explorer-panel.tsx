/**
 * The two panels of a map explorer: the list with filters, and the details of
 * the selected item. Wide screens get a sidebar and a card over the map; small
 * screens get shadcn drawers. The drawers are not modal, so the map above them
 * stays usable.
 */
import { useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { useIsMobile } from '@/lib/use-viewport'
import { cn } from '@/lib/utils'
import { Card } from '@/components/ui/card'
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer'
import type { ListDrawer } from './use-list-drawer'

export function ListPanel({
  id,
  label,
  title,
  status,
  actions,
  className,
  open,
  list,
  children,
}: {
  id: string
  label: string
  title: string
  status: ReactNode
  actions: ReactNode
  className?: string
  open: boolean
  list: ListDrawer
  children: ReactNode
}) {
  const heading = 'font-pixel text-xl leading-none font-normal'
  const header = (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
      <div className="min-w-0">
        {list.mobile ? <DrawerTitle render={<h1 />} className={heading}>{title}</DrawerTitle> : <h1 className={heading}>{title}</h1>}
        <p className="mt-1 truncate font-mono text-meta text-muted-foreground" aria-live="polite">
          {status}
        </p>
      </div>
      <div className="flex gap-1">{actions}</div>
    </div>
  )

  if (!list.mobile) {
    return (
      <aside id={id} aria-label={label} className={cn('z-10 flex min-h-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground', className, !open && 'hidden')}>
        {header}
        {children}
      </aside>
    )
  }
  return (
    <InPage>
      {(anchor) => (
        <Drawer
          open
          modal={false}
          disablePointerDismissal
          showSwipeHandle
          snapPoints={list.snapPoints}
          snapPoint={list.snapPoint}
          onSnapPointChange={list.onSnapPointChange}
          // Swiped down past the lowest position, or Escape: lower it instead of removing the list.
          onOpenChange={(next) => !next && list.onSnapPointChange(null)}
        >
          <DrawerContent
            id={id}
            aria-label={label}
            container={anchor}
            // Details cover the list at the same height.
            inert={list.covered}
            // Do not focus the search on load: that would raise the on-screen keyboard.
            initialFocus={false}
            // The popup is as tall as the screen and shifted down; the padding ends the scroll area at the visible edge.
            className="max-h-none pb-(--drawer-snap-point-offset)"
          >
            {header}
            <div inert={!open} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-color:var(--muted-foreground)_transparent] [scrollbar-width:thin]">
              {children}
            </div>
          </DrawerContent>
        </Drawer>
      )}
    </InPage>
  )
}

/**
 * Mounts a drawer at this place in the page instead of in <body>, so it shows
 * when the explorer is fullscreen and later panels stack above earlier ones.
 */
function InPage({ children }: { children: (anchor: HTMLElement) => ReactNode }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  return (
    <div ref={setAnchor} className="contents">
      {anchor && children(anchor)}
    </div>
  )
}

const slide = {
  initial: { opacity: 0, x: 16 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: 16 },
  transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
} as const

export function DetailsPanel({
  label,
  testId,
  className,
  onClose,
  children,
}: {
  label: string
  testId?: string
  className?: string
  onClose: () => void
  /** Gets the close action: on small screens the drawer slides away before `onClose` runs. */
  children: (close: () => void) => ReactNode
}) {
  const mobile = useIsMobile()
  const [open, setOpen] = useState(true)
  if (!mobile) {
    return (
      <motion.aside {...slide} aria-label={label} data-testid={testId} className={cn('absolute top-2 right-12 z-20 max-w-[calc(100%-4rem)]', className)}>
        <Card className="gap-0 py-0">{children(onClose)}</Card>
      </motion.aside>
    )
  }
  return (
    <InPage>
      {(anchor) => (
        <Drawer open={open} modal={false} disablePointerDismissal showSwipeHandle onOpenChange={setOpen} onOpenChangeComplete={(isOpen) => !isOpen && onClose()}>
          <DrawerContent aria-label={label} data-testid={testId} container={anchor} initialFocus={false} className="h-[50dvh] max-h-none">
            {/* Scrolls inside; the header (with the close button) and the footer links stay in reach. */}
            <Card className="min-h-0 flex-1 gap-0 overflow-y-auto overscroll-contain border-0 bg-popover py-0 *:shrink-0 *:data-[slot=card-footer]:sticky *:data-[slot=card-footer]:bottom-0 *:data-[slot=card-footer]:mt-auto *:data-[slot=card-footer]:bg-popover *:data-[slot=card-header]:sticky *:data-[slot=card-header]:top-0 *:data-[slot=card-header]:z-10 *:data-[slot=card-header]:bg-popover">
              {children(() => setOpen(false))}
            </Card>
          </DrawerContent>
        </Drawer>
      )}
    </InPage>
  )
}
