import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { TransitNetworkSummary, Vehicle } from '@shared/domain'
import { queries } from '@/lib/api'
import { MODE_PLURAL, PROVIDER_LABEL, formatAge, formatAverageDelay, formatClock, formatDelay, stationName, trainLabel } from '@/lib/format'
import { ModeGlyph, Warnings } from '@/features/transport/common'
import { cn } from '@/lib/utils'
import { ErrorState, FreshnessIndicator, LiveDot, SectionLabel, Stat, StatusBadge } from '@/components/status'
import { BarListSkeleton, NetworkStatsSkeleton, RankListSkeleton, TableSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useNow } from '@/lib/use-now'

type SortKey = 'number' | 'speed' | 'delay'

/** A row's first cell: a row header, set like a body cell. */
const ROW_HEAD = 'h-auto py-1.5 font-mono text-xs normal-case text-foreground'

const SOURCE_COLUMNS = ['Source', 'Endpoint', 'State', 'Fetched', 'Refresh', 'Records', 'Rejected']

export function NetworkPage() {
  const network = useQuery(queries.network())
  const trains = useQuery(queries.trains({ limit: 500 }))
  const sources = useQuery(queries.sources())
  const now = useNow(1000)
  const n = network.data?.data

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border p-4 sm:p-8">
        <div>
          <p className="label">Finnish transport network · current snapshot</p>
          <h1 className="mt-2 font-pixel text-5xl leading-none sm:text-6xl">Network</h1>
        </div>
        <FreshnessIndicator freshness={network.data?.freshness} error={network.isError} />
      </header>

      {network.isError && !n && <ErrorState error={network.error} onRetry={() => void network.refetch()} className="m-4 sm:m-8" />}
      <Warnings warnings={network.data?.warnings} className="rounded-none border-x-0 border-t-0" />

      <AllModes transit={n?.transit} loading={network.isPending} />

      <p className="label border-b border-border px-4 py-2 sm:px-8">Railway · Digitraffic</p>

      <div className="grid grid-cols-2 border-b border-border md:grid-cols-5 [&>*]:border-border [&>*:not(:last-child)]:border-r max-md:[&>*:not(:last-child)]:border-b max-md:[&>*:nth-child(2n)]:border-r-0 max-md:[&>*:last-child]:col-span-2">
        <Stat label="Active trains" value={n?.activeVehicles} pixel loading={network.isPending} hint="with a current position" />
        <Stat label="On time" value={n?.onTime} pixel loading={network.isPending} hint={n && n.activeVehicles ? `${Math.round((n.onTime / n.activeVehicles) * 100)}% of active` : ' '} />
        <Stat label="Delayed" value={n?.delayed} pixel accent loading={network.isPending} hint="≥ 3 min behind schedule" />
        <Stat label="Unknown" value={n?.unknown} pixel loading={network.isPending} hint="no delay data, not counted as on time" />
        <Stat
          label="Average delay"
          value={n ? (n.averageDelaySeconds === null ? 'n/a' : formatAverageDelay(n.averageDelaySeconds)) : undefined}
          pixel
          loading={network.isPending}
          hint="trains with known delay, early = 0"
        />
      </div>
      <div className="grid grid-cols-2 border-b border-border font-mono text-xs md:grid-cols-4 [&>*]:border-border [&>*]:px-4 [&>*]:py-2 md:[&>*:first-child]:pl-8 [&>*:not(:last-child)]:border-r max-md:[&>*:nth-child(2n)]:border-r-0 max-md:[&>*:nth-child(-n+2)]:border-b">
        <p>Cancelled (active): <span className="tabular-nums">{n?.cancelledActive ?? '—'}</span></p>
        <p>Cancelled today: <span className="tabular-nums">{n?.cancelledScheduled ?? '—'}</span></p>
        <p>Running now: <span className="tabular-nums">{n?.runningScheduled ?? '—'}</span></p>
        <p>Stale positions (&gt; 2 min): <span className="tabular-nums">{n?.staleVehicles ?? '—'}</span></p>
      </div>

      <div className="grid gap-8 p-4 sm:p-8 lg:grid-cols-3">
        <section className="lg:col-span-1">
          <SectionLabel>By train type</SectionLabel>
          <p className="mt-1 font-mono text-meta text-muted-foreground">Current breakdown. No history is stored, so there are no trend charts.</p>
          {network.isPending && <BarListSkeleton kind="type" rows={8} />}
          {n && (
            <ul className="mt-3 space-y-1.5 font-mono text-xs">
              {n.byType.map((t) => (
                <li key={t.trainType} className="grid grid-cols-[3rem_1fr_2.5rem] items-center gap-2">
                  <span>{t.trainType}</span>
                  <Progress aria-hidden value={(t.count / Math.max(1, n.byType[0]!.count)) * 100} className="[&_[data-slot=progress-track]]:h-3" />
                  <span className="text-right tabular-nums">{t.count}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="lg:col-span-1">
          <SectionLabel>Fastest now</SectionLabel>
          <MiniList vehicles={n?.fastest} loading={network.isPending} metric={(v) => `${v.speedKmh} km/h`} />
        </section>
        <section className="lg:col-span-1">
          <SectionLabel>Most delayed now</SectionLabel>
          <MiniList vehicles={n?.mostDelayed} loading={network.isPending} metric={(v) => formatDelay(v.delaySeconds)} markLate />
        </section>
      </div>

      <section className="px-4 pb-8 sm:px-8">
        <SectionLabel>Data sources</SectionLabel>
        {sources.isPending && <TableSkeleton label="Loading data sources" className="mt-3 min-w-[960px]" columns={SOURCE_COLUMNS} rows={7} />}
        {sources.data && (
          <div className="mt-3">
            <Table className="min-w-[960px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {SOURCE_COLUMNS.map((h) => (
                    <TableHead key={h} scope="col">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sources.data.data.map((s) => (
                  <TableRow key={s.id}>
                    <TableHead scope="row" className={ROW_HEAD}>
                      {s.name}
                    </TableHead>
                    <TableCell className="whitespace-normal break-words text-muted-foreground">{s.endpoint}</TableCell>
                    <TableCell className="max-w-64 whitespace-normal">
                      <span className="inline-flex items-center gap-1.5 uppercase">
                        <LiveDot state={s.state === 'ok' ? 'live' : s.state === 'stale' ? 'stale' : s.state === 'disabled' || s.state === 'idle' ? 'paused' : 'error'} /> {s.state}
                      </span>
                      {s.error && <span className="block text-meta break-words text-muted-foreground">{s.error}</span>}
                    </TableCell>
                    <TableCell className="tabular-nums">{s.fetchedAt ? `${formatClock(s.fetchedAt)} · ${formatAge(s.fetchedAt, now)}` : '—'}</TableCell>
                    <TableCell className="tabular-nums">{s.ttlSeconds >= 3600 ? `${s.ttlSeconds / 3600} h` : `${s.ttlSeconds} s`}</TableCell>
                    <TableCell className="tabular-nums">{s.records ?? '—'}</TableCell>
                    <TableCell className="tabular-nums">{s.rejectedRecords ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="mt-2 font-mono text-meta text-muted-foreground">
              State is observed when this page asks: ok = fresh snapshot, stale = provider failed and an older snapshot is served, error = no data, disabled = not configured in this deployment. Not an uptime history.
            </p>
          </div>
        )}
      </section>

      <section className="px-4 pb-8 sm:px-8">
        <SectionLabel>Live vehicles</SectionLabel>
        {trains.isPending && <TableSkeleton label="Loading vehicles" className="mt-3 min-w-[720px]" columns={['Train', 'Route', 'Next', 'km/h', 'Delay', 'Status', 'Observed']} rows={12} rowClassName="h-[33px]" />}
        {trains.isError && !trains.data && <ErrorState error={trains.error} className="mt-3" />}
        {trains.data && <VehicleTable vehicles={trains.data.data} />}
      </section>
    </>
  )
}

function MiniList({ vehicles, loading, metric, markLate }: { vehicles?: Vehicle[]; loading: boolean; metric: (v: Vehicle) => string; markLate?: boolean }) {
  if (loading) return <RankListSkeleton />
  if (!vehicles) return <p className="mt-3 font-mono text-xs">Unavailable.</p>
  if (vehicles.length === 0) return <p className="mt-3 font-mono text-xs">None right now.</p>
  return (
    <ol className="mt-3 font-mono text-xs">
      {vehicles.map((v, i) => (
        <li key={v.id} className="grid grid-cols-[1.5rem_4.5rem_1fr_auto] items-baseline gap-2 border-b border-border-subtle py-1.5">
          <span className="text-muted-foreground tabular-nums">{i + 1}</span>
          <Link to="/transport/trains/$date/$number" params={{ date: v.departureDate!, number: v.vehicleNumber }} className="hover:underline">
            {trainLabel(v.trainType, v.vehicleNumber)}
          </Link>
          <span className="truncate text-muted-foreground">
            {v.origin?.code ?? '?'} → {v.destination?.code ?? '?'}
          </span>
          <span className={cn('tabular-nums', markLate && v.status === 'delayed' && 'text-status-delayed')}>{metric(v)}</span>
        </li>
      ))}
    </ol>
  )
}

function VehicleTable({ vehicles }: { vehicles: Vehicle[] }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'number', dir: 1 })
  const [showAll, setShowAll] = useState(false)
  const value = (v: Vehicle) => (sort.key === 'number' ? Number(v.vehicleNumber) : sort.key === 'speed' ? (v.speedKmh ?? -1) : (v.delaySeconds ?? -Infinity))
  const sorted = [...vehicles].sort((a, b) => (value(a) - value(b)) * sort.dir)
  const rows = showAll ? sorted : sorted.slice(0, 50)

  const header = (key: SortKey, label: string) => (
    <TableHead scope="col" aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <Button
        variant="ghost"
        size="xs"
        className="-ml-2 font-mono text-caption font-normal text-muted-foreground hover:text-foreground"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : key === 'number' ? 1 : -1 }))}
      >
        {label} {sort.key === key ? (sort.dir === 1 ? '↑' : '↓') : ''}
      </Button>
    </TableHead>
  )

  return (
    <div className="mt-3">
      <Table className="min-w-[720px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {header('number', 'Train')}
            <TableHead scope="col">Route</TableHead>
            <TableHead scope="col">Next</TableHead>
            {header('speed', 'km/h')}
            {header('delay', 'Delay')}
            <TableHead scope="col">Status</TableHead>
            <TableHead scope="col">Observed</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((v) => (
            <TableRow key={v.id}>
              <TableHead scope="row" className={ROW_HEAD}>
                <Link to="/transport/trains/$date/$number" params={{ date: v.departureDate!, number: v.vehicleNumber }} className="hover:underline">
                  {trainLabel(v.trainType, v.vehicleNumber)}
                </Link>
                {v.commuterLine && <span className="ml-1 text-muted-foreground">{v.commuterLine}</span>}
              </TableHead>
              <TableCell>
                {stationName(v.origin)} → {stationName(v.destination)}
              </TableCell>
              <TableCell>{stationName(v.nextStation)}</TableCell>
              <TableCell className="tabular-nums">{v.speedKmh ?? '—'}</TableCell>
              <TableCell className={cn('tabular-nums', v.status === 'delayed' && 'text-status-delayed')}>{v.delaySeconds === null ? '—' : formatDelay(v.delaySeconds)}</TableCell>
              <TableCell>
                <StatusBadge status={v.status} />
              </TableCell>
              <TableCell className="tabular-nums">
                {formatClock(v.observedAt)}
                {v.stale && ' · stale'}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {vehicles.length > 50 && (
        <Button variant="link" className="mt-3" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show first 50' : `Show all ${vehicles.length}`}
        </Button>
      )}
    </div>
  )
}

/** Multimodal figures: every provider, a commuter train seen by both counted once. */
function AllModes({ transit: t, loading }: { transit: TransitNetworkSummary | null | undefined; loading: boolean }) {
  if (!t && loading)
    return (
      <section aria-label="All modes" className="border-b border-border">
        <NetworkStatsSkeleton />
      </section>
    )
  if (!t) return <p className="border-b border-border px-4 py-3 font-mono text-xs sm:px-8">Multimodal summary unavailable.</p>
  const max = Math.max(1, ...t.byMode.map((m) => m.count))
  return (
    <section aria-label="All modes" className="border-b border-border">
      <div className="grid grid-cols-2 border-b border-border md:grid-cols-4 [&>*]:border-border [&>*:not(:last-child)]:border-r max-md:[&>*:nth-child(-n+2)]:border-b max-md:[&>*:nth-child(2n)]:border-r-0">
        <Stat label="Vehicles, all modes" value={t.vehicles} pixel hint="with or without position" />
        <Stat label="Delay known" value={t.delay.known} pixel hint={`${t.delay.delayed} delayed · ${t.delay.unknown} unknown`} />
        <Stat label="Merged trains" value={t.identity.merged} pixel hint={`${t.identity.ambiguous + t.identity.conflict} not merged (ambiguous or conflicting)`} />
        <Stat label="Active disruptions" value={t.activeDisruptions ?? '—'} pixel hint={<Link to="/disruptions" className="underline underline-offset-2">HSL service alerts</Link>} />
      </div>
      {t && (
        <div className="grid gap-8 p-4 sm:p-8 lg:grid-cols-2">
          <div>
            <SectionLabel>By mode</SectionLabel>
            <ul className="mt-3 space-y-1.5 font-mono text-xs">
              {t.byMode.map((m) => (
                <li key={m.mode ?? 'unknown'} className="grid grid-cols-[6rem_1fr_3rem] items-center gap-2">
                  <span className="inline-flex items-center gap-1.5">
                    <ModeGlyph mode={m.mode} /> {m.mode ? MODE_PLURAL[m.mode] : 'Unknown'}
                  </span>
                  <Progress aria-hidden value={(m.count / max) * 100} className="[&_[data-slot=progress-track]]:h-3" />
                  <span className="text-right tabular-nums">{m.count}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 font-mono text-meta text-muted-foreground">
              HSL realtime feeds carry no delay: their vehicles count as unknown, never as on time.
              {t.coverage && ` Coverage ${t.coverage.minLat.toFixed(2)}–${t.coverage.maxLat.toFixed(2)}°N, ${t.coverage.minLon.toFixed(2)}–${t.coverage.maxLon.toFixed(2)}°E.`}
            </p>
          </div>
          <div>
            <SectionLabel>By provider</SectionLabel>
            <Table className="mt-3">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {['Provider', 'Records', 'Positioned', 'Rejected', 'State'].map((h) => (
                    <TableHead key={h} scope="col">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {t.byProvider.map((p) => (
                  <TableRow key={p.provider}>
                    <TableHead scope="row" className={ROW_HEAD}>
                      {PROVIDER_LABEL[p.provider]}
                    </TableHead>
                    <TableCell className="tabular-nums">{p.records}</TableCell>
                    <TableCell className="tabular-nums">{p.positioned}</TableCell>
                    <TableCell className="tabular-nums">{p.rejected ?? '—'}</TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5 uppercase">
                        <LiveDot state={p.state === 'ok' ? 'live' : p.state === 'stale' ? 'stale' : 'error'} /> {p.state}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="mt-2 font-mono text-meta text-muted-foreground">Records before reconciliation; a merged commuter train appears under both providers here and once above.</p>
          </div>
        </div>
      )}
    </section>
  )
}
