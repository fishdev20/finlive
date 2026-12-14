/**
 * Loading compositions. Each one copies the grid, type and spacing of the
 * content it stands for, so the content arrives without a shift; e2e/loading.spec.ts
 * compares the heights. Use them only while there is no data: docs/LOADING_STATES.md.
 */
import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { LoadingRegion } from '@/components/loading'
import { SectionLabel, Stat } from '@/components/status'
import { Button } from '@/components/ui/button'
import { CardAction, CardContent, CardFooter, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

type Variant = React.ComponentProps<typeof Skeleton>['variant']
/** Null: something else on the page announces the loading. */
type Labelled = { label?: string | null }

/** Uneven widths read as text; the order is fixed, so nothing changes between renders. */
const WIDTHS = ['w-24', 'w-16', 'w-32', 'w-20', 'w-28']
const width = (i: number) => WIDTHS[i % WIDTHS.length]!
const times = <T,>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i))

/** A placeholder for one line of text: exactly one line high in the type set by `className` or the parent. */
export function SkeletonLine({ className, width: w = 'w-24', variant }: { className?: string; width?: string; variant?: Variant }) {
  return (
    <div className={cn('flex h-lh min-w-0 items-center', className)}>
      <Skeleton variant={variant} className={cn('h-[0.75em] max-w-full', w)} />
    </div>
  )
}

/** A note that wraps: `phone` is its number of lines below the `sm` breakpoint. */
export function SkeletonText({ className, lines = 1, phone = lines }: { className?: string; lines?: number; phone?: number }) {
  return (
    <div className={className}>
      {times(Math.max(lines, phone), (i) => (
        <SkeletonLine key={i} className={cn(i >= lines && 'sm:hidden')} width={i === 0 ? 'w-80' : 'w-40'} />
      ))}
    </div>
  )
}

// ---- vehicles ----------------------------------------------------------------------------

/** The vehicle cards (rows) of the live map lists. */
export function VehicleCardsSkeleton({ label = 'Loading vehicles', rows = 16, kind = 'vehicle' }: Labelled & { rows?: number; kind?: 'vehicle' | 'train' }) {
  return (
    <LoadingRegion label={label}>
      {times(rows, (i) => (
        <div
          key={i}
          data-slot="vehicle-card-skeleton"
          className={cn(
            'grid items-center gap-2 border-b border-border-subtle px-3 py-1.5 font-mono text-xs pointer-coarse:min-h-11',
            kind === 'train' ? 'grid-cols-[auto_4.5rem_1fr_auto]' : 'grid-cols-[auto_5.5rem_1fr_auto]',
          )}
        >
          <Skeleton variant="static" className="size-2.5" />
          <SkeletonLine variant="static" width={i % 3 ? 'w-16' : 'w-12'} />
          <SkeletonLine variant="static" width={width(i)} />
          <SkeletonLine variant="static" width="w-8" />
        </div>
      ))}
    </LoadingRegion>
  )
}

/**
 * Contents of the vehicle details drawer, for use inside DetailsPanel. The
 * close button works, so it stays outside the hidden regions.
 */
export function VehicleDetailsSkeleton({
  label = 'Loading vehicle details',
  fields = ['Speed', 'Delay', 'Status', 'Heading', 'Next stop', 'Occupancy'],
  links = 3,
  closeLabel = 'Close vehicle details',
  onClose,
}: Labelled & { fields?: string[]; links?: 2 | 3; closeLabel?: string; onClose: () => void }) {
  return (
    <>
      <CardHeader className="border-b border-border p-3">
        <LoadingRegion label={label}>
          <div className="grid gap-1">
            <SkeletonLine className="label" width="w-32" />
            <Skeleton variant="pixel" className="h-[1.875rem] w-40" />
            <SkeletonLine className="font-mono text-xs" width="w-48" />
          </div>
        </LoadingRegion>
        <CardAction>
          <Button size="icon-xs" variant="ghost" onClick={onClose} aria-label={closeLabel}>
            <X />
          </Button>
        </CardAction>
      </CardHeader>
      {/* Not in a region: the drawer pins its header and footer, which must be its direct children. Nothing here takes focus. */}
      <div aria-hidden className="grid grid-cols-2 border-b border-border font-mono text-xs [&>div]:border-border [&>div]:p-2.5 [&>div:nth-child(odd)]:border-r [&>div:not(:nth-last-child(-n+2))]:border-b">
        {fields.map((field, i) => (
          <div key={field}>
            <p className="label">{field}</p>
            {i < 2 ? (
              <div className="flex h-lh items-center font-pixel text-2xl">
                <Skeleton variant="pixel" className="h-6 w-14" />
              </div>
            ) : (
              <SkeletonLine className="mt-1" width={width(i)} />
            )}
          </div>
        ))}
      </div>
      <CardContent aria-hidden className="space-y-1.5 p-3 font-mono text-xs">
        <SkeletonLine width="w-40" />
        <SkeletonLine width="w-32" />
        <SkeletonLine width="w-48" />
      </CardContent>
      <CardFooter aria-hidden className={cn('grid border-border bg-transparent p-0 [&>div:not(:last-child)]:border-r', links === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
        {times(links, (i) => (
          <div key={i} className="grid h-8 place-items-center border-border pointer-coarse:h-10">
            <Skeleton variant="static" className="h-2.5 w-14" />
          </div>
        ))}
      </CardFooter>
    </>
  )
}

// ---- statistics --------------------------------------------------------------------------

export interface StatPlaceholder {
  label: string
  /** The hint when it is known before the data; otherwise the number of lines it takes on a phone. */
  hint?: string | number
  /** Set in the text face instead of Geist Pixel. */
  plain?: boolean
}

/** A row of loading Stat cells. `className` is the page's own grid. */
export function StatsSkeleton({ stats, className }: { stats: StatPlaceholder[]; className: string }) {
  return (
    <div className={className}>
      {stats.map((s) => (
        <Stat key={s.label} label={s.label} value={null} loading pixel={!s.plain} hint={typeof s.hint === 'number' ? <SkeletonText phone={s.hint} /> : s.hint} />
      ))}
    </div>
  )
}

/** Labelled bars: vehicles by mode, trains by type. */
export function BarListSkeleton({ label = null, rows = 5, kind = 'mode' }: Labelled & { rows?: number; kind?: 'mode' | 'type' }) {
  return (
    <LoadingRegion label={label} className="mt-3 space-y-1.5 font-mono text-xs">
      <div className="space-y-1.5">
        {times(rows, (i) => (
          <div key={i} className={cn('grid items-center gap-2', kind === 'mode' ? 'grid-cols-[6rem_1fr_3rem]' : 'grid-cols-[3rem_1fr_2.5rem]')}>
            <SkeletonLine variant="static" width={i % 2 ? 'w-12' : 'w-16'} />
            <Skeleton variant="static" className={cn('h-3', ['w-full', 'w-3/5', 'w-2/5', 'w-1/4', 'w-1/6', 'w-1/12'][i % 6])} />
            <SkeletonLine variant="static" className="justify-end" width="w-6" />
          </div>
        ))}
      </div>
    </LoadingRegion>
  )
}

/** Short ranked lists: fastest and most delayed trains. */
export function RankListSkeleton({ label = null, rows = 5 }: Labelled & { rows?: number }) {
  return (
    <LoadingRegion label={label} className="mt-3 font-mono text-xs">
      {times(rows, (i) => (
        <div key={i} className="grid grid-cols-[1.5rem_4.5rem_1fr_auto] gap-2 border-b border-border-subtle py-1.5">
          <span className="text-muted-foreground tabular-nums">{i + 1}</span>
          <SkeletonLine variant="static" width="w-14" />
          <SkeletonLine variant="static" width={width(i)} />
          <SkeletonLine variant="static" width="w-12" />
        </div>
      ))}
    </LoadingRegion>
  )
}

/** The "All modes" block of the network page: figures, bars by mode, table by provider. */
export function NetworkStatsSkeleton({ label = 'Loading network statistics' }: Labelled) {
  return (
    <LoadingRegion label={label}>
      <StatsSkeleton
        className="grid grid-cols-2 border-b border-border md:grid-cols-4 [&>*]:border-border [&>*:not(:last-child)]:border-r max-md:[&>*:nth-child(-n+2)]:border-b max-md:[&>*:nth-child(2n)]:border-r-0"
        stats={[
          { label: 'Vehicles, all modes', hint: 'with or without position' },
          { label: 'Delay known', hint: 1 },
          { label: 'Merged trains', hint: 2 },
          { label: 'Active disruptions', hint: 'HSL service alerts' },
        ]}
      />
      <div className="grid gap-8 p-4 sm:p-8 lg:grid-cols-2">
        <div>
          <SectionLabel>By mode</SectionLabel>
          <BarListSkeleton rows={6} />
          <SkeletonText className="mt-2 font-mono text-meta" lines={2} phone={3} />
        </div>
        <div>
          <SectionLabel>By provider</SectionLabel>
          <TableSkeleton className="mt-3" columns={['Provider', 'Records', 'Positioned', 'Rejected', 'State']} rows={2} />
          <p className="mt-2 font-mono text-meta text-muted-foreground">Records before reconciliation; a merged commuter train appears under both providers here and once above.</p>
        </div>
      </div>
    </LoadingRegion>
  )
}

// ---- tables ------------------------------------------------------------------------------

/** Any data table. `notOnPhones` names a column that small screens leave out. The column headings are known, so they are shown. `timeline`: the first column has the stop marks of a journey. */
export function TableSkeleton({
  label = null,
  columns,
  rows = 8,
  className,
  rowClassName,
  notOnPhones,
  timeline,
}: Labelled & { columns: string[]; notOnPhones?: string; rows?: number; className?: string; rowClassName?: string; timeline?: boolean }) {
  return (
    <LoadingRegion label={label}>
      <Table className={className}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {columns.map((c, i) => (
              <TableHead key={c} scope="col" className={cn(timeline && i === 0 && 'pl-9 max-sm:pl-9', c === notOnPhones && 'max-sm:hidden')}>
                {c}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {times(rows, (r) => (
            <TableRow key={r} className={cn('hover:bg-transparent', rowClassName)}>
              {columns.map((c, i) => (
                <TableCell key={c} className={cn(timeline && i === 0 && 'relative h-8 pl-9 max-sm:pl-9', c === notOnPhones && 'max-sm:hidden')}>
                  {timeline && i === 0 && (
                    <span className="absolute inset-y-0 left-2 grid w-4 place-items-center">
                      <Skeleton variant="static" className="size-2.5 rounded-full" />
                    </span>
                  )}
                  <SkeletonLine variant="static" width={i === 0 && !timeline ? 'w-12' : (['w-28', 'w-12', 'w-16', 'w-20'] as const)[(r + i) % 4]} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </LoadingRegion>
  )
}

/** Departures of a stop or a station. */
export function DepartureTableSkeleton({ label = 'Loading departures', columns = ['Sched.', 'Est.', 'Route', 'To', 'Delay'], rows = 10, notOnPhones, className }: Labelled & { columns?: string[]; rows?: number; notOnPhones?: string; className?: string }) {
  return <TableSkeleton label={label} notOnPhones={notOnPhones} columns={columns} rows={rows} className={cn('mt-3', className)} />
}

// ---- routes ------------------------------------------------------------------------------

/** Identity panel at the top of a detail page: label and freshness, title, text lines, badges, buttons. */
export function HeaderPanelSkeleton({
  title = 'text-5xl sm:text-6xl',
  line = 'font-mono text-sm',
  tag = 'w-20',
  badges = 0,
  buttons,
  children,
}: {
  title?: string
  line?: string
  /** Width of the label: a long one pushes the freshness to a second line on phones. */
  tag?: string
  badges?: number
  /** Widths of the buttons, so that they wrap like the real ones. */
  buttons: string[]
  children?: ReactNode
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SkeletonLine className="label" width={tag} />
        <SkeletonLine className="font-mono text-xs" width="w-56" />
      </div>
      <div className={cn('font-pixel leading-none', title)}>
        <Skeleton variant="pixel" className="h-lh w-3/5 max-w-72" />
      </div>
      <SkeletonLine className={line} width="w-56" />
      {badges > 0 && <div className="flex flex-wrap gap-2">{times(badges, (i) => <Skeleton key={i} className="h-5 w-24" />)}</div>}
      <div className="flex flex-wrap gap-2">{buttons.map((w) => <Skeleton key={w} variant="static" className={cn('h-9 pointer-coarse:h-10', w)} />)}</div>
      {children}
    </>
  )
}

/** The route's identity panel with its direction buttons. */
export function RoutePanelSkeleton({ label = 'Loading route' }: Labelled) {
  return (
    <LoadingRegion label={label} className="contents">
      <div className="flex flex-col gap-4">
        <HeaderPanelSkeleton title="text-6xl" line="text-sm" buttons={['w-44', 'w-48']}>
          <div>
            <p className="label">Pattern</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {times(2, (i) => (
                <Skeleton key={i} variant="static" className="h-7 w-32 pointer-coarse:h-9" />
              ))}
            </div>
          </div>
        </HeaderPanelSkeleton>
      </div>
    </LoadingRegion>
  )
}

/** Numbered stops of a route. */
export function StopListSkeleton({ label = null, rows = 16 }: Labelled & { rows?: number }) {
  return (
    <LoadingRegion label={label} className="mt-3 font-mono text-xs">
      {times(rows, (i) => (
        <div key={i} className="flex gap-3 border-b border-border-subtle py-1">
          <span className="w-6 text-right text-muted-foreground tabular-nums">{i + 1}</span>
          <SkeletonLine variant="static" width={width(i)} />
          <SkeletonLine variant="static" className="ml-auto" width="w-10" />
        </div>
      ))}
    </LoadingRegion>
  )
}

/** The grid of routes on /routes. */
export function RouteCardsSkeleton({ label = 'Loading routes', rows = 24 }: Labelled & { rows?: number }) {
  return (
    <LoadingRegion label={label}>
      <SkeletonLine className="mb-3 font-mono text-xs" />
      <div className="grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
        {times(rows, (i) => (
          <div key={i} className="flex items-center gap-3 bg-background px-3 py-2">
            <Skeleton variant="static" className="size-2.5" />
            <Skeleton variant="static" className="h-4 w-10" />
            <SkeletonLine variant="static" className="ml-1 text-sm" width={i % 2 ? 'w-40' : 'w-28'} />
          </div>
        ))}
      </div>
    </LoadingRegion>
  )
}

/** Small lists in panels: next departures of a station. */
export function ListSkeleton({ label = 'Loading departures', rows = 5 }: Labelled & { rows?: number }) {
  return (
    <LoadingRegion label={label} className="font-mono text-xs">
      {times(rows, (i) => (
        <div key={i} className="flex gap-2 border-b border-border-subtle py-1">
          <SkeletonLine variant="static" width="w-9" />
          <SkeletonLine variant="static" className="w-14" width="w-10" />
          <SkeletonLine variant="static" width={width(i)} />
        </div>
      ))}
    </LoadingRegion>
  )
}

// ---- Agent Inspector ---------------------------------------------------------------------

const RESPONSE_FIELDS = ['Request', 'Accept', 'Status', 'Content-Type', 'Vary', 'Duration', 'Body size', 'Records', 'Data freshness', 'Applied filters', 'Tokens (est.)']
const COMPARED_FIELDS = ['Status', 'Content-Type', 'Vary', 'Duration', 'Body', 'Records', 'Data freshness', 'Applied filters', 'Tokens (est.)']

/** The response of the Agent Inspector: one representation, or the comparison of three. */
export function InspectorSkeleton({ label = 'Requesting', compare }: Labelled & { compare?: boolean }) {
  const fields = compare ? COMPARED_FIELDS : RESPONSE_FIELDS
  return (
    <LoadingRegion label={label}>
      <div className="space-y-4">
        <div className={cn(!compare && 'border border-border')}>
          <Table className={cn(compare && 'min-w-[520px]')}>
            {compare && (
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {['Same URL', 'HTML', 'Markdown', 'JSON'].map((h) => (
                    <TableHead key={h} scope="col">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
            )}
            <TableBody>
              {fields.map((f, i) => (
                <TableRow key={f} className={cn('hover:bg-transparent', !compare && 'border-border')}>
                  <TableHead scope="row" className={cn('h-auto py-1.5', !compare && 'w-[8.5rem] border-r border-border')}>
                    {f}
                  </TableHead>
                  {times(compare ? 3 : 1, (c) => (
                    <TableCell key={c}>
                      <SkeletonLine variant="static" width={width(i + c)} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {!compare && <Skeleton variant="static" className="h-[34px] border border-border bg-transparent" />}
        <div className="border border-border">
          <div className="h-[33px] border-b border-border" />
          <Skeleton variant="scan" className="bg-transparent p-3 font-mono text-meta leading-relaxed">
            {times(14, (i) => (
              <SkeletonLine key={i} variant="static" width={['w-2/5', 'w-4/5', 'w-3/5', 'w-11/12', 'w-1/3'][i % 5]} />
            ))}
          </Skeleton>
        </div>
      </div>
    </LoadingRegion>
  )
}

// ---- maps --------------------------------------------------------------------------------

/**
 * Covers a map until its first frame. Lies over the canvas but under the map's
 * own controls, and lets the pointer through. `failed`: the basemap cannot be
 * loaded, so the area stays hatched and still; the map component says why.
 */
export function MapSkeleton({ label = 'Loading map', failed, className }: Labelled & { failed?: boolean; className?: string }) {
  return (
    <div data-testid="map-skeleton" data-state={failed ? 'failed' : 'loading'} className={cn('pointer-events-none absolute inset-0 z-[1]', className)}>
      {failed ? (
        <Skeleton variant="hatch" className="size-full" />
      ) : (
        <LoadingRegion label={label} className="size-full">
          <Skeleton variant="hatch" className="size-full" />
          <Skeleton variant="scan" className="absolute inset-0 grid place-items-center bg-transparent">
            <span className="z-10 border border-primary-foreground bg-primary px-2 py-1 font-mono text-meta text-primary-foreground">Loading map</span>
          </Skeleton>
        </LoadingRegion>
      )}
    </div>
  )
}
