import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from '@tanstack/react-router'
import type { BoardEntry } from '@shared/domain'
import { isGone, queries } from '@/lib/api'
import { formatCoord, formatDelay, formatTime, stationName, trainLabel } from '@/lib/format'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { ErrorState, FreshnessIndicator, SectionLabel, Stat } from '@/components/status'
import { StationPageSkeleton } from '@/components/page-skeletons'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { RailMap } from '@/features/map/rail-map'

export function StationPage() {
  const { code: raw } = useParams({ from: '/stations/$code' })
  const code = raw.toUpperCase()
  const board = useQuery(queries.board(code))

  if (board.isPending) return <StationPageSkeleton />
  // A failed refresh keeps what is already shown; only a missing item replaces it.
  if (!board.data || isGone(board.error)) {
    const notFound = isGone(board.error)
    return (
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-8">
        <p className="label">Station {code}</p>
        {notFound ? (
          <>
            <h1 className="font-pixel text-4xl">Unknown station</h1>
            <p className="text-sm">No railway station has the code {code}.</p>
          </>
        ) : (
          <ErrorState error={board.error} onRetry={() => void board.refetch()} />
        )}
      </div>
    )
  }

  const { station, arrivals, departures } = board.data.data
  const s = board.data.summary
  return (
    <>
      <div className="grid border-b border-border lg:grid-cols-12">
        <header className="flex flex-col gap-4 p-4 sm:p-8 lg:col-span-8 lg:border-r lg:border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label">
              {station.kind.replace(/_/g, ' ')} · {station.code}
              {station.passengerTraffic ? ' · passenger traffic' : ''}
            </p>
            <FreshnessIndicator freshness={board.data.freshness} error={board.isError} />
          </div>
          <h1 className="font-pixel text-5xl leading-none sm:text-6xl">{stationName(station)}</h1>
          <p className="font-mono text-xs text-muted-foreground">
            {formatCoord(station.latitude, station.longitude)}
            {station.uicCode !== null && ` · UIC ${station.uicCode}`}
          </p>
          <Link to="/agent" search={{ path: `/stations/${station.code}` }} className={cn(buttonVariants({ variant: 'outline' }), 'self-start')}>
            Agent representation
          </Link>
        </header>
        <RailMap className="min-h-[220px] lg:col-span-4 max-lg:border-t max-lg:border-border" point={station} interactive={false} initialZoom={11} />
      </div>
      <div className="grid grid-cols-3 border-b border-border [&>*:not(:last-child)]:border-r [&>*]:border-border">
        <Stat label="Departures" value={s.departures} pixel hint="upcoming, listed" />
        <Stat label="Arrivals" value={s.arrivals} pixel hint="upcoming, listed" />
        <Stat label="Late departures" value={s.delayedDepartures} pixel accent={s.delayedDepartures > 0} hint="≥ 3 min" />
      </div>
      <div className="grid gap-8 p-4 sm:p-8 lg:grid-cols-2">
        <section>
          <SectionLabel>Departures</SectionLabel>
          <Board entries={departures} kind="departure" />
        </section>
        <section>
          <SectionLabel>Arrivals</SectionLabel>
          <Board entries={arrivals} kind="arrival" />
        </section>
      </div>
    </>
  )
}

function Board({ entries, kind }: { entries: BoardEntry[]; kind: 'arrival' | 'departure' }) {
  if (entries.length === 0) return <p className="mt-3 font-mono text-xs">No upcoming {kind}s.</p>
  return (
    <Table className="mt-3 sm:min-w-[480px]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col">Sched.</TableHead>
          <TableHead scope="col" className="max-sm:hidden">Est.</TableHead>
          <TableHead scope="col">Train</TableHead>
          <TableHead scope="col">{kind === 'arrival' ? 'From' : 'To'}</TableHead>
          <TableHead scope="col">Track</TableHead>
          <TableHead scope="col">Delay</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((e) => (
          <TableRow key={`${e.trainId}-${e.scheduledAt}`} className={cn(e.cancelled && 'line-through')}>
            <TableCell className="tabular-nums">
              {formatTime(e.scheduledAt)}
              {/* Phones have no room for the estimate column: it sits under the scheduled time. */}
              {e.estimatedAt && <span className="block text-muted-foreground sm:hidden">~{formatTime(e.estimatedAt)}</span>}
            </TableCell>
            <TableCell className="tabular-nums text-muted-foreground max-sm:hidden">{e.estimatedAt ? `~${formatTime(e.estimatedAt)}` : '—'}</TableCell>
            <TableCell>
              <Link to="/transport/trains/$date/$number" params={{ date: e.departureDate, number: String(e.trainNumber) }} className="hover:underline">
                {e.commuterLine ? <Badge variant="outline" className="mr-1 h-4 px-1">{e.commuterLine}</Badge> : null}
                {trainLabel(e.trainType, e.trainNumber)}
              </Link>
            </TableCell>
            <TableCell className="max-sm:whitespace-normal">{stationName(kind === 'arrival' ? e.origin : e.destination)}</TableCell>
            <TableCell>{e.track ?? '—'}</TableCell>
            <TableCell className={cn('tabular-nums', (e.delaySeconds ?? 0) >= 180 && 'text-status-delayed')}>
              {e.cancelled ? 'Cancelled' : e.delaySeconds === null ? '—' : formatDelay(e.delaySeconds)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
