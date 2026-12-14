/**
 * Contents of a long page: marks the part being read, opens the subsections of
 * its section, and keeps the mark in view inside its own scroll area.
 */
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { ScrollArea } from '@/components/ui/scroll-area'

export type TocItem = { id: string; title: string; children?: Array<{ id: string; title: string }> }

/** Distance from the top of the window within which a heading counts as reached. */
const READING_LINE = 96

/** The id of the last heading at or above the reading line. */
function findCurrent(ids: string[]): string | undefined {
  const top = (id: string) => document.getElementById(id)?.getBoundingClientRect().top ?? Infinity
  // A heading that was just jumped to wins over one beside it or right below it, and
  // over earlier ones when the page is too short to bring it to the top.
  const target = decodeURIComponent(location.hash.slice(1))
  if (ids.includes(target)) {
    const y = top(target)
    const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 2
    if (y >= 0 && y <= (atEnd ? innerHeight : READING_LINE)) return target
  }
  let current = ids[0]
  let best = -Infinity
  for (const id of ids) {
    const y = top(id)
    if (y <= READING_LINE && y > best + 1) [current, best] = [id, y]
  }
  return current
}

export function TableOfContents({ items, className }: { items: TocItem[]; className?: string }) {
  const [current, setCurrent] = useState<string | undefined>(items[0]?.id)
  const area = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const ids = items.flatMap((item) => [item.id, ...(item.children ?? []).map((c) => c.id)])
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setCurrent(findCurrent(ids)))
    }
    update()
    for (const event of ['scroll', 'resize', 'hashchange']) addEventListener(event, update, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      for (const event of ['scroll', 'resize', 'hashchange']) removeEventListener(event, update)
    }
  }, [items])

  // Scrolls the list only; scrollIntoView would move the page too.
  useEffect(() => {
    const viewport = area.current?.querySelector('[data-slot=scroll-area-viewport]')
    const link = viewport?.querySelector('[aria-current]')
    if (!viewport || !link) return
    const box = viewport.getBoundingClientRect()
    const row = link.getBoundingClientRect()
    const margin = 48 // clear of the fade
    if (row.top < box.top + margin) viewport.scrollTop += row.top - box.top - margin
    else if (row.bottom > box.bottom - margin) viewport.scrollTop += row.bottom - box.bottom + margin
  }, [current])

  const link = (id: string, title: string, className: string) => (
    <a
      href={`#${id}`}
      aria-current={current === id ? 'location' : undefined}
      className={cn('relative flex min-h-8 items-center hover:text-foreground hover:underline hover:underline-offset-4 pointer-coarse:min-h-10', className)}
    >
      {title}
    </a>
  )

  return (
    <nav aria-label="Table of contents" className={cn('border-y border-border-subtle pt-4 text-sm', className)}>
      <h2 className="mb-2 font-semibold">Table of contents</h2>
      <ScrollArea
        ref={area}
        className="flex max-h-72 flex-col xl:max-h-[calc(100svh-8rem)] [&_[data-slot=scroll-area-scrollbar]]:w-1 [&_[data-slot=scroll-area-scrollbar]]:border-0 [&_[data-slot=scroll-area-scrollbar]]:p-0 [&_[data-slot=scroll-area-thumb]]:bg-foreground"
      >
        <ol className="pr-4 pb-4 text-muted-foreground">
          {items.map((item) => {
            const open = current === item.id || item.children?.some((c) => c.id === current)
            return (
              <li key={item.id}>
                {link(item.id, item.title, open ? 'font-medium text-foreground' : '')}
                {open && item.children && (
                  <ol className="ml-1 border-l border-border-subtle">
                    {item.children.map((c) => (
                      <li key={c.id}>
                        {link(c.id, c.title, cn('pl-3', current === c.id && 'font-medium text-foreground before:absolute before:inset-y-1 before:-left-px before:w-0.5 before:bg-foreground'))}
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            )
          })}
        </ol>
      </ScrollArea>
    </nav>
  )
}
