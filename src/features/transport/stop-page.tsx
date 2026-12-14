import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from '@tanstack/react-router'
import type { Departure } from '@shared/domain'
import { isGone, queries } from '@/lib/api'
import { formatCoord, formatDelay, formatTime, modeLabel } from '@/lib/format'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ErrorState, FreshnessIndicator, SectionLabel, Stat } from '@/components/status'
import { StopPageSkeleton } from '@/components/page-skeletons'
import { TransitMap } from '@/features/map/transit-map'
import { ModeGlyph, ModeTag, Warnings } from './common'
import { AlertList } from './disruptions-page'

const SOURCE_LABEL: Record<Departure['source'], string> = {
  digitransit: 'Digitransit (timetable + realtime)',
  'hsl-trip-updates': 'HSL trip updates (predictions only)',
  digitraffic: 'Digitraffic',
}

export function StopPage() {
  const { id } = useParams({ from: '/stops/$id' })
  const q = useQuery(queries.stop(id))
  const nearby = useQuery({
    ...queries.vehicles({ lat: q.data?.data.stop.latitude, lon: q.data?.data.stop.longitude, radius: 1500, limit: 200 }),
    enabled: Boolean(q.data),
  })

  if (q.isPending) return <StopPageSkeleton />
  // A failed refresh keeps what is already shown; only a missing item replaces it.
  if (!q.data || isGone(q.error)) {
    const gone = isGone(q.error)
    return (
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-8">
        <p className="label">Stop {id}</p>
        {gone ? <h1 className="font-pixel text-4xl">Unknown stop</h1> : <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      </div>
    )
  }
  const doc = q.data
  const { stop, departures, alerts } = doc.data
  const s = doc.summary
  return (
    <>
      <div className="grid border-b border-border lg:grid-cols-12">
        <header className="flex flex-col gap-4 p-4 sm:p-8 lg:col-span-7 lg:border-r lg:border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label flex flex-wrap items-center gap-2">
              Stop {stop.code ? `· ${stop.code}` : ''} ·{' '}
              {stop.modes.map((m) => (
                <ModeTag key={m} mode={m} />
              ))}
              {stop.platform ? `· platform ${stop.platform}` : ''}
            </p>
            <FreshnessIndicator freshness={doc.freshness} error={q.isError} />
          </div>
          <h1 className="font-pixel text-5xl leading-none sm:text-6xl">{stop.name}</h1>
          <p className="font-mono text-xs text-muted-foreground">{formatCoord(stop.latitude, stop.longitude)}</p>
          <Warnings warnings={doc.warnings} />
          <div className="flex flex-wrap gap-2">
            <Link to="/transport" search={{ lat: stop.latitude, lon: stop.longitude, radius: 1000 }} className={buttonVariants({ variant: 'outline' })}>
              Vehicles within 1 km
            </Link>
            {stop.provider === 'digitraffic' && stop.code && (
              <Link to="/stations/$code" params={{ code: stop.code }} className={buttonVariants({ variant: 'outline' })}>
                Station board
              </Link>
            )}
            <Link to="/agent" search={{ path: doc.url }} className={buttonVariants({ variant: 'outline' })}>
              Agent representation
            </Link>
          </div>
        </header>
        <TransitMap
          className="min-h-[260px] lg:col-span-5 max-lg:border-t max-lg:border-border"
          vehicles={nearby.data?.data}
          point={stop}
          initialZoom={14}
          interactive={false}
          label={`Map around ${stop.name}`}
        />
      </div>
      <div className="grid grid-cols-3 border-b border-border [&>*:not(:last-child)]:border-r [&>*]:border-border">
        <Stat label="Departures" value={s.departures ?? '—'} pixel hint="next, listed" />
        <Stat label="With realtime" value={s.realtime ?? '—'} pixel />
        <Stat label="Delay known" value={s.delayKnown ?? '—'} pixel hint={s.departuresSource === 'hsl-trip-updates' ? 'no timetable without Digitransit' : undefined} />
      </div>
      <div className="grid gap-8 p-4 sm:p-8 lg:grid-cols-[2fr_1fr]">
        <section>
          <SectionLabel>Departures</SectionLabel>
          {s.departuresSource && <p className="mt-2 font-mono text-meta text-muted-foreground">Source: {SOURCE_LABEL[s.departuresSource]}. Times are Europe/Helsinki.</p>}
          <DepartureTable departures={departures ?? []} />
        </section>
        <section>
          <SectionLabel>Alerts</SectionLabel>
          {stop.provider === 'hsl' ? <AlertList alerts={alerts} empty="No active alerts here." /> : <p className="mt-3 font-mono text-xs">Railway notices are not included.</p>}
          {stop.routes.length > 0 && (
            <>
              <SectionLabel className="mt-8">
                Routes
              </SectionLabel>
              <p className="mt-3 flex flex-wrap gap-2 font-mono text-xs">
                {stop.routes.map((r) => (
                  <Link key={r} to="/routes/$id" params={{ id: r }} className="border border-border px-1.5 py-0.5 hover:bg-foreground hover:text-background">
                    {r.replace(/^hsl:/, '')}
                  </Link>
                ))}
              </p>
            </>
          )}
        </section>
      </div>
    </>
  )
}

function DepartureTable({ departures }: { departures: Departure[] }) {
  if (departures.length === 0) return <p className="mt-3 font-mono text-xs">No upcoming departures listed.</p>
  // HSL predictions come without a timetable: a column that is empty in every row is left out.
  const has = {
    scheduled: departures.some((d) => d.scheduledAt),
    headsign: departures.some((d) => d.headsign),
    delay: departures.some((d) => d.delaySeconds !== null || d.cancelled),
  }
  return (
    <Table className={cn('mt-3', has.scheduled && 'sm:min-w-[520px]')}>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {has.scheduled && <TableHead scope="col">Sched.</TableHead>}
          <TableHead scope="col" className={cn(!has.headsign && 'w-32')}>Est.</TableHead>
          <TableHead scope="col">Route</TableHead>
          {has.headsign && <TableHead scope="col">To</TableHead>}
          {has.delay && <TableHead scope="col">Delay</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {departures.map((d, i) => (
          <TableRow key={`${d.trip?.id ?? d.routeId}-${d.estimatedAt ?? d.scheduledAt}-${i}`} className={cn(d.cancelled && 'line-through')}>
            {has.scheduled && <TableCell className="tabular-nums">{formatTime(d.scheduledAt)}</TableCell>}
            <TableCell className="tabular-nums">{d.estimatedAt ? `${d.realtime ? '~' : ''}${formatTime(d.estimatedAt)}` : '—'}</TableCell>
            <TableCell>
              <span className="inline-flex items-center gap-1.5" title={modeLabel(d.mode)}>
                <ModeGlyph mode={d.mode} />
                {d.routeId?.startsWith('hsl:') ? (
                  <Link to="/routes/$id" params={{ id: d.routeId }} className="hover:underline">
                    {d.routeName ?? d.routeId}
                  </Link>
                ) : (
                  (d.routeName ?? '—')
                )}
              </span>
            </TableCell>
            {has.headsign && <TableCell className="max-sm:whitespace-normal">{d.headsign ?? '—'}</TableCell>}
            {has.delay && (
              <TableCell className={cn('tabular-nums', (d.delaySeconds ?? 0) >= 180 && 'text-status-delayed')}>
                {d.cancelled ? 'Cancelled' : d.delaySeconds === null ? '—' : formatDelay(d.delaySeconds)}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
