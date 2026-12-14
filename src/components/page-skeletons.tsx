/**
 * Whole pages while they load: first their code (router), then their data
 * (the page itself), with the same skeleton for both.
 */
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { LoadingRegion } from '@/components/loading'
import { SectionLabel } from '@/components/status'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DepartureTableSkeleton,
  HeaderPanelSkeleton,
  MapSkeleton,
  RoutePanelSkeleton,
  SkeletonLine,
  SkeletonText,
  StatsSkeleton,
  StopListSkeleton,
  TableSkeleton,
  VehicleCardsSkeleton,
  type StatPlaceholder,
} from '@/components/skeletons'

/** The showcase passes null: a preview is not something that loads, so it is not announced. */
type Labelled = { label?: string | null }

const THREE_STATS = 'grid grid-cols-3 border-b border-border [&>*:not(:last-child)]:border-r [&>*]:border-border'

/** Identity panel beside a map, a row of figures, then the page's own sections. */
export function DetailPageSkeleton({
  label,
  header,
  headerClassName,
  mapClassName,
  stats,
  statsClassName = THREE_STATS,
  children,
}: {
  label: string | null
  header: ReactNode
  headerClassName: string
  mapClassName: string
  stats: StatPlaceholder[]
  statsClassName?: string
  children: ReactNode
}) {
  return (
    <LoadingRegion label={label}>
      <div className="grid border-b border-border lg:grid-cols-12">
        <div className={cn('flex flex-col gap-4 p-4 sm:p-8 lg:border-r lg:border-border', headerClassName)}>{header}</div>
        <div className={cn('relative max-lg:border-t max-lg:border-border', mapClassName)}>
          <MapSkeleton label={null} />
        </div>
      </div>
      <StatsSkeleton stats={stats} className={statsClassName} />
      {children}
    </LoadingRegion>
  )
}

export const VehiclePageSkeleton = ({ label = 'Loading vehicle' }: Labelled) => (
  <DetailPageSkeleton
    label={label}
    header={<HeaderPanelSkeleton badges={2} buttons={['w-24', 'w-36', 'w-48']} />}
    headerClassName="lg:col-span-7"
    mapClassName="min-h-[320px] lg:col-span-5"
    stats={[{ label: 'Speed', hint: 'km/h' }, { label: 'Delay', hint: 2 }, { label: 'Heading', hint: 1, plain: true }, { label: 'Occupancy', hint: 1, plain: true }]}
    statsClassName="grid grid-cols-2 border-b border-border sm:grid-cols-4 [&>*]:border-border [&>*:not(:last-child)]:border-r max-sm:[&>*:nth-child(-n+2)]:border-b"
  >
    <div className="p-4 sm:p-8">
      <SectionLabel>Stops of this trip</SectionLabel>
      <SkeletonText className="mt-2 font-mono text-meta" phone={3} />
      <TableSkeleton className="mt-4" columns={['Stop', 'Actual or estimate']} rows={12} timeline />
    </div>
  </DetailPageSkeleton>
)

export const TrainPageSkeleton = ({ label = 'Loading train' }: Labelled) => (
  <DetailPageSkeleton
    label={label}
    header={<HeaderPanelSkeleton tag="w-60" badges={2} buttons={['w-40', 'w-32', 'w-48']} />}
    headerClassName="lg:col-span-8"
    mapClassName="min-h-[220px] lg:col-span-4"
    stats={[{ label: 'Current speed', hint: 'km/h' }, { label: 'Delay', hint: 'at last reported point' }, { label: 'Next stop', hint: 1, plain: true }, { label: 'Position', hint: 1, plain: true }]}
    statsClassName="grid grid-cols-2 border-b border-border md:grid-cols-4 [&>*]:border-border [&>*:not(:last-child)]:border-r max-md:[&>*:nth-child(2)]:border-r-0 max-md:[&>*:nth-child(-n+2)]:border-b"
  >
    <div className="p-4 sm:p-8">
      <SectionLabel>Timetable</SectionLabel>
      <p className="mt-2 font-mono text-meta text-muted-foreground">Times in Finnish local time. Actual times are reported by the provider; estimates are live forecasts.</p>
      <TableSkeleton className="mt-4 min-w-[640px]" columns={['Station', 'Track', 'Arr. sched.', 'Arr. actual/est.', 'Dep. sched.', 'Dep. actual/est.', 'Delay']} rows={16} timeline />
    </div>
  </DetailPageSkeleton>
)

export const StopPageSkeleton = ({ label = 'Loading stop' }: Labelled) => (
  <DetailPageSkeleton
    label={label}
    header={<HeaderPanelSkeleton line="font-mono text-xs" tag="w-60" buttons={['w-44', 'w-48']} />}
    headerClassName="lg:col-span-7"
    mapClassName="min-h-[260px] lg:col-span-5"
    stats={[{ label: 'Departures', hint: 'next, listed' }, { label: 'With realtime' }, { label: 'Delay known' }]}
  >
    <div className="grid gap-8 p-4 sm:p-8 lg:grid-cols-[2fr_1fr]">
      <div>
        <SectionLabel>Departures</SectionLabel>
        <SkeletonText className="mt-2 font-mono text-meta" phone={2} />
        <DepartureTableSkeleton label={null} rows={12} />
      </div>
      <div>
        <SectionLabel>Alerts</SectionLabel>
        <SkeletonLine className="mt-3 font-mono text-xs" width="w-40" />
      </div>
    </div>
  </DetailPageSkeleton>
)

export const StationPageSkeleton = ({ label = 'Loading station' }: Labelled) => (
  <DetailPageSkeleton
    label={label}
    header={<HeaderPanelSkeleton line="font-mono text-xs" tag="w-60" buttons={['w-48']} />}
    headerClassName="lg:col-span-8"
    mapClassName="min-h-[220px] lg:col-span-4"
    stats={[{ label: 'Departures', hint: 'upcoming, listed' }, { label: 'Arrivals', hint: 'upcoming, listed' }, { label: 'Late departures', hint: '≥ 3 min' }]}
  >
    <div className="grid gap-8 p-4 sm:p-8 lg:grid-cols-2">
      {(['Departures', 'Arrivals'] as const).map((board) => (
        <div key={board}>
          <SectionLabel>{board}</SectionLabel>
          <DepartureTableSkeleton label={null} columns={['Sched.', 'Est.', 'Train', board === 'Arrivals' ? 'From' : 'To', 'Track', 'Delay']} notOnPhones="Est." className="sm:min-w-[480px]" />
        </div>
      ))}
    </div>
  </DetailPageSkeleton>
)

export const RoutePageSkeleton = ({ label = 'Loading route' }: Labelled) => (
  <DetailPageSkeleton
    label={label}
    header={<RoutePanelSkeleton label={null} />}
    headerClassName="lg:col-span-5"
    mapClassName="min-h-[360px] lg:col-span-7"
    stats={[{ label: 'Live vehicles', hint: 'with a position now' }, { label: 'Patterns', hint: 'main variants' }, { label: 'Active alerts' }]}
  >
    <div className="grid gap-8 p-4 sm:p-8 lg:grid-cols-2">
      <div>
        <SectionLabel>Stops</SectionLabel>
        <StopListSkeleton />
      </div>
      <div>
        <SectionLabel>Service alerts</SectionLabel>
        <SkeletonLine className="mt-3 font-mono text-xs" width="w-48" />
      </div>
    </div>
  </DetailPageSkeleton>
)

/** A live map page while its code loads. Once the page is there, the list and the map have their own skeletons. */
export function ExplorerSkeleton({ label = 'Loading live map', title, sidebarClassName, kind }: Labelled & { title: string; sidebarClassName: string; kind: 'vehicle' | 'train' }) {
  return (
    <LoadingRegion label={label} className="relative h-[calc(100svh-3rem-1px)] shrink-0 overflow-hidden">
      <div className="flex h-full max-md:flex-col">
        <div className={cn('flex min-h-0 flex-col overflow-hidden border-sidebar-border bg-sidebar max-md:order-last max-md:h-1/2 max-md:border-t md:border-r', sidebarClassName)}>
          <div className="border-b border-border px-3 py-2">
            <p className="font-pixel text-xl leading-none">{title}</p>
            <SkeletonLine className="mt-1 font-mono text-meta" width="w-40" />
          </div>
          <div className="space-y-3 border-b border-border p-3">
            <Skeleton variant="static" className="h-9" />
            <Skeleton variant="static" className="h-9 max-md:hidden" />
            <Skeleton variant="static" className="h-9 max-md:hidden" />
          </div>
          <VehicleCardsSkeleton label={null} rows={20} kind={kind} />
        </div>
        <div className="relative min-h-0 flex-1">
          <MapSkeleton label={null} />
        </div>
      </div>
    </LoadingRegion>
  )
}

export const TransportPageSkeleton = ({ label }: Labelled) => <ExplorerSkeleton label={label} title="Live transport" sidebarClassName="md:w-[360px]" kind="vehicle" />
export const TrainsMapPageSkeleton = ({ label }: Labelled) => <ExplorerSkeleton label={label} title="Live trains" sidebarClassName="md:w-[340px]" kind="train" />
