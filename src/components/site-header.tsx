import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ChevronDown, Menu, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button, buttonVariants } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

const NAV = [
  { to: '/transport', label: 'Live map' },
  { to: '/transport/trains', label: 'Trains' },
  { to: '/routes', label: 'Routes' },
  { to: '/disruptions', label: 'Disruptions' },
  { to: '/network', label: 'Network' },
  { to: '/agent', label: 'Agent inspector' },
  { to: '/docs', label: 'Docs' },
] as const

/** Data credits (licence attribution) and machine-readable entry points. */
const REFERENCES = [
  {
    title: 'Data',
    links: [
      { href: 'https://www.digitraffic.fi/en/railway-traffic/', label: 'Fintraffic / digitraffic.fi', note: 'CC BY 4.0' },
      { href: 'https://www.hsl.fi/en/hsl/open-data', label: 'HSL open data', note: 'CC BY 4.0' },
    ],
  },
  {
    title: 'Map',
    links: [
      { href: 'https://openfreemap.org', label: 'OpenFreeMap', note: '© OpenMapTiles' },
      { href: 'https://www.openstreetmap.org/copyright', label: 'OpenStreetMap', note: '© contributors' },
    ],
  },
  {
    title: 'For agents',
    links: [
      { href: '/llms.txt', label: '/llms.txt', note: 'Markdown' },
      { href: '/openapi.json', label: '/openapi.json', note: 'OpenAPI 3.1' },
    ],
  },
] as const

export function Wordmark({ className }: { className?: string }) {
  return (
    <Link to="/" className={cn('flex items-center gap-2 font-pixel text-lg leading-none tracking-tight', className)}>
      <span aria-hidden className="grid grid-cols-2 gap-px">
        <span className="size-1.5 bg-ink" />
        <span className="size-1.5 bg-signal" />
        <span className="size-1.5 bg-ink" />
        <span className="size-1.5 bg-ink" />
      </span>
      FINLIVE
    </Link>
  )
}

function References() {
  return REFERENCES.map((group) => (
    <section key={group.title} aria-label={group.title} className="border-ink px-4 py-2 not-last:border-b">
      <h2 className="label">{group.title}</h2>
      <ul>
        {group.links.map((l) => (
          <li key={l.href}>
            <a href={l.href} className="flex min-h-8 items-center justify-between gap-3 font-mono text-xs hover:text-signal-ink pointer-coarse:min-h-10">
              <span className="underline underline-offset-2">{l.label}</span>
              <span className="text-right text-meta text-muted-foreground">{l.note}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  ))
}

export function SiteHeader({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <header className={cn('relative z-20 border-b border-ink bg-paper', className)}>
      <div className="flex h-12 items-center justify-between gap-4 px-4 lg:pr-0">
        <Wordmark />

        {/* Wide screens: links in the bar, references in a dropdown. */}
        <div className="hidden self-stretch lg:flex">
          <nav aria-label="Main" className="flex">
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={buttonVariants({ variant: 'ghost', className: 'h-full border-y-0 border-r-0 border-l-ink px-4 hover:bg-ink hover:text-paper' })}
                activeProps={{ className: 'bg-ink text-paper' }}
                activeOptions={{ includeSearch: false, exact: item.to === '/transport' }}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <Popover>
            <PopoverTrigger
              render={<Button variant="ghost" className="h-full border-y-0 border-r-0 border-l-ink px-4 hover:bg-ink hover:text-paper aria-expanded:bg-ink aria-expanded:text-paper" />}
            >
              References <ChevronDown />
            </PopoverTrigger>
            <PopoverContent aria-label="References" className="w-80">
              <References />
            </PopoverContent>
          </Popover>
        </div>

        {/* Small screens: one dropdown over the page, so opening it never moves the content. */}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger render={<Button variant="outline" size="icon" className="lg:hidden" aria-label={open ? 'Close menu' : 'Open menu'} />}>
            {open ? <X /> : <Menu />}
          </PopoverTrigger>
          <PopoverContent aria-label="Menu" sideOffset={10} className="w-80 lg:hidden">
            <nav id="mobile-nav" aria-label="Main">
              {NAV.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className={buttonVariants({ variant: 'ghost', size: 'lg', className: 'w-full justify-start border-x-0 border-t-0 border-b-ink px-4 text-xs' })}
                  activeProps={{ className: 'bg-ink text-paper' }}
                  activeOptions={{ includeSearch: false, exact: item.to === '/transport' }}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <References />
          </PopoverContent>
        </Popover>
      </div>
    </header>
  )
}
