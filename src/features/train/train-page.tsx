import { TrainPageSkeleton } from '@/components/page-skeletons';
import { ErrorState, FreshnessIndicator, SectionLabel, Stat, StatusBadge } from '@/components/status';
import { TimelineStop, type TimelineTrack } from '@/components/timeline';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { RailMap } from '@/features/map/rail-map';
import { getJson, isGone, queries } from '@/lib/api';
import { formatAge, formatClock, formatCoord, formatDelay, formatTime, stationName, trainLabel } from '@/lib/format';
import { useExplorer } from '@/lib/store';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import type { TimetableEvent } from '@shared/domain';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { Check, Copy, Crosshair } from 'lucide-react';
import { useState } from 'react';

export function TrainPage() {
  const { date, number } = useParams({ from: '/transport/trains/$date/$number' })
  const train = useQuery(queries.train(date, number))
  const selectTrain = useExplorer((s) => s.selectTrain)
  const resetFilters = useExplorer((s) => s.resetFilters)
  const navigate = useNavigate()
  const now = useNow(1000)
  const path = `/transport/trains/${date}/${number}`

  if (train.isPending) return <TrainPageSkeleton />
  // A failed refresh keeps what is already shown; only a missing item replaces it.
  if (!train.data || isGone(train.error)) {
    const notFound = isGone(train.error)
    return (
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-8">
        <p className="label">Train {number} · {date}</p>
        {notFound ? (
          <>
            <h1 className="font-pixel text-4xl">Train not found</h1>
            <p className="text-sm">Digitraffic has no train {number} departing on {date}.</p>
            <Link to="/transport/trains" className={cn(buttonVariants({ variant: 'link' }), 'self-start')}>
              Back to live trains
            </Link>
          </>
        ) : (
          <ErrorState error={train.error} onRetry={() => void train.refetch()} />
        )}
      </div>
    )
  }

  const doc = train.data
  const t = doc.data
  const p = t.position

  const track = () => {
    resetFilters()
    selectTrain(t.id)
    void navigate({ to: '/transport/trains' })
  }

  return (
    <>
      <div className="grid border-b border-border lg:grid-cols-12">
        <header className="flex flex-col gap-4 p-4 sm:p-8 lg:col-span-8 lg:border-r lg:border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label">
              {t.trainCategory ?? 'Train'} · {t.operator?.toUpperCase() ?? '—'} · {date}
            </p>
            <FreshnessIndicator freshness={doc.freshness} error={train.isError} />
          </div>
          <h1 className="font-pixel text-5xl leading-none sm:text-6xl">{trainLabel(t.trainType, t.trainNumber)}</h1>
          <p className="font-mono text-sm">
            {stationName(t.origin)} <span className="text-muted-foreground">→</span> {stationName(t.destination)}
            {t.commuterLine && <Badge variant="outline" className="ml-2 border-border">Line {t.commuterLine}</Badge>}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={t.status} />
            {t.cancelled && <span className="font-mono text-xs uppercase">Train cancelled</span>}
            <span className="font-mono text-meta text-muted-foreground">{t.id}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={track} disabled={!p}>
              <Crosshair /> Track on map
            </Button>
            <CopyJson path={`/api/trains/${date}/${number}`} />
            <Link to="/agent" search={{ path }} className={buttonVariants({ variant: 'outline' })}>
              Agent representation
            </Link>
          </div>
        </header>
        <div className="min-h-[220px] lg:col-span-4">
          {p ? (
            <RailMap className="h-full min-h-[220px] max-lg:border-t max-lg:border-border" point={p} interactive={false} initialZoom={8} />
          ) : (
            <div className="flex h-full min-h-[220px] items-center justify-center bg-dither p-6 max-lg:border-t max-lg:border-border">
              <p className="border border-border bg-background px-3 py-2 font-mono text-xs">No current position reported</p>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 border-b border-border md:grid-cols-4 [&>*]:border-border [&>*:not(:last-child)]:border-r max-md:[&>*:nth-child(2)]:border-r-0 max-md:[&>*:nth-child(-n+2)]:border-b">
        <Stat label="Current speed" value={p?.speedKmh ?? '—'} hint={p ? 'km/h' : 'no position'} pixel />
        <Stat label="Delay" value={t.delaySeconds === null ? '—' : formatDelay(t.delaySeconds)} hint="at last reported point" pixel accent={t.status === 'delayed'} />
        <Stat label="Next stop" value={stationName(t.nextStation)} hint={t.nextStation?.code} />
        <Stat
          label="Position"
          value={p ? formatCoord(p.latitude, p.longitude) : '—'}
          hint={p ? `${formatClock(p.observedAt)} · ${formatAge(p.observedAt, now)}${p.stale ? ' · stale' : ''}` : t.runningCurrently ? 'running, no GPS fix' : 'not running'}
          className="[&>span:nth-child(2)]:text-base"
        />
      </div>

      <section className="p-4 sm:p-8">
        <SectionLabel>Timetable</SectionLabel>
        <p className="mt-2 font-mono text-meta text-muted-foreground">Times in Finnish local time. Actual times are reported by the provider; estimates are live forecasts.</p>
        <Timetable events={t.timetable} />
      </section>
    </>
  )
}

function Timetable({ events }: { events: TimetableEvent[] }) {
  // Merge arrival + departure at the same station into one row.
  const rows: { station: TimetableEvent['station']; arrival?: TimetableEvent; departure?: TimetableEvent }[] = []
  for (const e of events) {
    const last = rows.at(-1)
    if (last && last.station.code === e.station.code && e.type === 'departure' && !last.departure) last.departure = e
    else rows.push({ station: e.station, [e.type]: e })
  }
  const isCancelled = (r: (typeof rows)[number]) => (r.departure ?? r.arrival)!.cancelled
  const passedIdx = rows.findLastIndex((r) => (r.departure ?? r.arrival)?.actualAt)
  // The next stop, or the one the train stands at. -1 when the journey is over or cancelled.
  const currentIdx = rows.findIndex((r, i) => i > passedIdx && !isCancelled(r))
  const atStation = Boolean(rows[currentIdx]?.arrival?.actualAt)
  /** The line from stop `i` to the one after it. */
  const track = (i: number): TimelineTrack | undefined => {
    if (i < 0 || i >= rows.length - 1) return undefined
    if (i < passedIdx || (atStation && i < currentIdx)) return 'passed'
    return passedIdx >= 0 && i < currentIdx ? 'active' : 'ahead'
  }

  return (
    <Table className="mt-4 min-w-[640px]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col" className="pl-9 max-sm:pl-9">Station</TableHead>
          <TableHead scope="col">Track</TableHead>
          <TableHead scope="col">Arr. sched.</TableHead>
          <TableHead scope="col">Arr. actual/est.</TableHead>
          <TableHead scope="col">Dep. sched.</TableHead>
          <TableHead scope="col">Dep. actual/est.</TableHead>
          <TableHead scope="col">Delay</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r, i) => {
          const last = r.departure ?? r.arrival!
          const passed = i <= passedIdx
          const current = i === currentIdx
          return (
            <TableRow key={`${r.station.code}-${i}`} aria-current={current ? 'step' : undefined} className={cn(passed && 'text-muted-foreground', current && 'bg-muted text-foreground')}>
              <TableHead scope="row" className={cn('relative h-8 py-1.5 pl-9 font-mono text-xs normal-case max-sm:pl-9', passed ? 'text-muted-foreground' : 'text-foreground')}>
                <TimelineStop state={last.cancelled ? 'cancelled' : passed ? 'passed' : current ? 'current' : 'ahead'} before={track(i - 1)} after={track(i)} />
                <Link to="/stations/$code" params={{ code: r.station.code }} className="hover:underline">
                  {stationName(r.station)}
                </Link>{' '}
                <span className="text-muted-foreground">{r.station.code}</span>
                {last.cancelled && <span className="ml-1 uppercase">cancelled</span>}
                {passed && !last.cancelled && <span className="sr-only">, passed</span>}
                {current && <Badge className="ml-2 h-4 px-1">{atStation ? 'At station' : passedIdx < 0 ? 'Departs here' : 'Next'}</Badge>}
              </TableHead>
              <TableCell>{last.track ?? '—'}</TableCell>
              <TableCell className="tabular-nums">{formatTime(r.arrival?.scheduledAt)}</TableCell>
              <TableCell className="tabular-nums">
                <ActualOrEstimate e={r.arrival} />
              </TableCell>
              <TableCell className="tabular-nums">{formatTime(r.departure?.scheduledAt)}</TableCell>
              <TableCell className="tabular-nums">
                <ActualOrEstimate e={r.departure} />
              </TableCell>
              <TableCell className={cn('tabular-nums', (last.delaySeconds ?? 0) >= 180 && 'text-status-delayed')}>
                {last.delaySeconds === null ? '—' : formatDelay(last.delaySeconds)}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function ActualOrEstimate({ e }: { e?: TimetableEvent }) {
  if (!e) return <>—</>
  if (e.actualAt) return <>{formatTime(e.actualAt)}</>
  if (e.estimatedAt) return <span className="text-muted-foreground">~{formatTime(e.estimatedAt)}</span>
  return <>—</>
}

function CopyJson({ path }: { path: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle')
  const copy = async () => {
    try {
      const doc = await getJson<unknown>(path)
      await navigator.clipboard.writeText(JSON.stringify(doc, null, 2))
      setState('copied')
    } catch {
      setState('error')
    }
    setTimeout(() => setState('idle'), 2000)
  }
  return (
    <Button variant="outline" onClick={copy}>
      {state === 'copied' ? <Check /> : <Copy />}
      {state === 'copied' ? 'Copied' : state === 'error' ? 'Copy failed' : 'Copy JSON'}
    </Button>
  )
}
