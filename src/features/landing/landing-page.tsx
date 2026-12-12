import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { motion } from 'motion/react'
import { ArrowRight } from 'lucide-react'
import { queries } from '@/lib/api'
import { buttonVariants } from '@/components/ui/button'
import { DitherRail } from '@/components/dither-rail'
import { FreshnessIndicator, SectionLabel, Stat } from '@/components/status'
import { cn } from '@/lib/utils'

const enter = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] } } as const

export function LandingPage() {
  const network = useQuery(queries.network())
  const n = network.data?.data
  const unavailable = network.isError && !n
  const value = (v: number | null | undefined, fmt: (x: number) => string = String) =>
    unavailable ? '—' : v === null ? 'n/a' : v === undefined ? '' : fmt(v)

  return (
    <>
      {/* Hero: Swiss grid, headline left, figure right */}
      <section className="grid border-b border-border lg:grid-cols-12">
        <div className="flex flex-col justify-between gap-10 p-4 pt-10 sm:p-8 lg:col-span-7 lg:border-r lg:border-border">
          <div className="flex items-center justify-between font-mono text-meta uppercase tracking-wider">
            <span>Finnish rail network · live</span>
            <span className="text-muted-foreground">60.17°N 24.94°E</span>
          </div>
          <motion.div {...enter}>
            <h1 className="font-pixel text-display uppercase">
              Finland
              <br />
              in motion
            </h1>
            <p className="mt-6 font-mono text-sm uppercase tracking-[0.2em]">
              One network, two interfaces
            </p>
            <p className="mt-6 max-w-xl text-base">
              Every train on the Finnish rail network, live. People get an interactive map. Agents get compact Markdown or structured JSON — from
              the same URL, chosen by the <code className="font-mono text-sm">Accept</code> header.
            </p>
          </motion.div>
          <div className="flex flex-wrap gap-3">
            <Link to="/transport/trains" className={buttonVariants({ size: 'lg', variant: 'signal' })}>
              Explore network <ArrowRight />
            </Link>
            <Link to="/agent" className={buttonVariants({ size: 'lg', variant: 'outline' })}>
              Agent inspector
            </Link>
          </div>
        </div>
        <div className="flex flex-col lg:col-span-5">
          <DitherRail className="aspect-[16/10] border-0 border-t border-border lg:aspect-auto lg:flex-1 lg:border-t-0" />
        </div>
      </section>

      {/* Live statistics */}
      <section aria-labelledby="live-stats" className="border-b border-border">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 sm:px-8">
          <h2 id="live-stats" className="label text-foreground">
            <span className="text-muted-foreground">01</span> Network now
          </h2>
          <FreshnessIndicator freshness={network.data?.freshness} error={network.isError} />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 [&>*]:border-border [&>*:not(:last-child)]:border-r max-md:[&>*:nth-child(2n)]:border-r-0 max-md:[&>*]:border-b max-md:[&>*:last-child]:col-span-2 max-md:[&>*:last-child]:border-b-0">
          <Stat label="Trains moving" value={value(n?.activeVehicles)} pixel loading={network.isPending} />
          <Stat label="On time" value={value(n?.onTime)} pixel loading={network.isPending} hint="< 3 min late" />
          <Stat label="Delayed" value={value(n?.delayed)} pixel accent loading={network.isPending} hint="≥ 3 min late" />
          <Stat label="Unknown status" value={value(n?.unknown)} pixel loading={network.isPending} hint="no delay data" />
          <Stat
            label="Avg delay"
            value={value(n?.averageDelaySeconds, (s) => `${(s / 60).toFixed(1)}m`)}
            pixel
            loading={network.isPending}
            hint="known delays only"
          />
        </div>
        {unavailable && <p className="border-t border-border px-4 py-3 font-mono text-xs sm:px-8">Live statistics are unavailable right now: {network.error.message}</p>}
      </section>

      {/* Two interfaces */}
      <section className="grid border-b border-border md:grid-cols-2">
        <div className="flex flex-col gap-4 p-4 sm:p-8 md:border-r md:border-border">
          <SectionLabel index="02">For people</SectionLabel>
          <h3 className="font-pixel text-3xl">Map-first explorer</h3>
          <p className="max-w-prose text-sm">
            Train positions, delays and timetables on a black-and-white map. Filter by type, speed and delay. Drill into any train or station.
          </p>
          <pre tabIndex={0} className="overflow-x-auto border border-border bg-muted p-3 font-mono text-xs">{'GET /transport/trains\nAccept: text/html\n\n→ 200 text/html  (interactive app)'}</pre>
          <Link to="/transport/trains" className={cn(buttonVariants({ variant: 'link' }), 'self-start')}>
            Open the live map
          </Link>
        </div>
        <div className="flex flex-col gap-4 p-4 sm:p-8">
          <SectionLabel index="03">For agents</SectionLabel>
          <h3 className="font-pixel text-3xl">Same URL, dedicated output</h3>
          <p className="max-w-prose text-sm">
            Markdown and JSON renderers are written for models, not scraped from the page: compact tables, explicit units, freshness and source on every response.
          </p>
          <pre tabIndex={0} className="overflow-x-auto border border-border bg-foreground p-3 font-mono text-xs text-background dark:bg-muted dark:text-foreground">
            {'curl -H "Accept: text/markdown" \\\n  '}
            {typeof window === 'undefined' ? '' : window.location.origin}
            {'/transport/trains\n\n→ 200 text/markdown · Vary: Accept'}
          </pre>
          <Link to="/agent" className={cn(buttonVariants({ variant: 'link' }), 'self-start')}>
            Compare representations in the inspector
          </Link>
        </div>
      </section>

      {/* Sources */}
      <section className="grid gap-4 p-4 sm:p-8 md:grid-cols-12">
        <div className="md:col-span-4">
          <SectionLabel index="04">Data</SectionLabel>
        </div>
        <dl className="grid gap-x-8 gap-y-3 font-mono text-xs md:col-span-8 md:grid-cols-2">
          <div>
            <dt className="label">Train positions & timetables</dt>
            <dd>Digitraffic Railway API, Fintraffic. CC BY 4.0. Positions refresh every 10 s, schedules every 30 s.</dd>
          </div>
          <div>
            <dt className="label">Basemap</dt>
            <dd>OpenFreeMap Positron · © OpenMapTiles · © OpenStreetMap contributors.</dd>
          </div>
          <div>
            <dt className="label">What is not here</dt>
            <dd>No history, occupancy or forecasts. Only what the provider publishes right now.</dd>
          </div>
          <div>
            <dt className="label">Discovery</dt>
            <dd>
              <a className="underline underline-offset-2 hover:bg-primary hover:text-primary-foreground" href="/llms.txt">/llms.txt</a> ·{' '}
              <a className="underline underline-offset-2 hover:bg-primary hover:text-primary-foreground" href="/openapi.json">/openapi.json</a> ·{' '}
              <Link className="underline underline-offset-2 hover:bg-primary hover:text-primary-foreground" to="/docs">/docs</Link>
            </dd>
          </div>
        </dl>
      </section>
    </>
  )
}
