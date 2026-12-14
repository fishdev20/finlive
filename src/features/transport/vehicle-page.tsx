import { VehiclePageSkeleton } from '@/components/page-skeletons';
import { ErrorState, FreshnessIndicator, SectionLabel, Stat, StatusBadge } from '@/components/status';
import { TimelineStop, type TimelineTrack } from '@/components/timeline';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TransitMap } from '@/features/map/transit-map';
import { isGone, queries } from '@/lib/api';
import { OCCUPANCY_LABEL, PROVIDER_LABEL, compass, formatAge, formatClock, formatDelay, formatSpeed, formatTime, modeLabel, stopName } from '@/lib/format';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { MAX_STOP_IDS, type TripStop, type VehicleDetail } from '@shared/domain';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { IdentityBadge, ModeTag, Warnings } from './common';
import { isHslId } from './derived-heading';
import { AlertList } from './disruptions-page';
import { ROUTE_NOTE_SHORT, useVehicleRoute } from './use-vehicle-route';

export function VehiclePage() {
  const { id } = useParams({ from: '/transport/vehicles/$id' })
  const q = useQuery(queries.vehicle(id))
  const now = useNow(1000)
  const route = useVehicleRoute(q.data?.data ?? null)
  const routeId = q.data?.data.routeId
  const routeDoc = useQuery({ ...queries.route(routeId ?? ''), enabled: isHslId(routeId), refetchInterval: 60_000 })
  // Coordinates of the trip's stops: the trip itself lists references only.
  const stopIds = q.data?.data.tripStops?.map((s) => s.stop.id).filter((x, i, all) => all.indexOf(x) === i).slice(0, MAX_STOP_IDS).join(',') ?? ''
  const tripStops = useQuery({ ...queries.stops({ id: stopIds, limit: MAX_STOP_IDS }), enabled: stopIds !== '' })
  const navigate = useNavigate()

  if (q.isPending) return <VehiclePageSkeleton />
  // A failed refresh keeps what is already shown; only a missing item replaces it.
  if (!q.data || isGone(q.error)) {
    const gone = isGone(q.error)
    return (
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-8">
        <p className="label">Vehicle {id}</p>
        {gone ? (
          <>
            <h1 className="font-pixel text-4xl">Not reporting now</h1>
            <p className="max-w-prose text-sm">
              No provider currently reports a vehicle with this id. Vehicles disappear from the realtime feeds when they finish a trip or stop sending positions.
            </p>
            <Link to="/transport" className={cn(buttonVariants({ variant: 'outline' }), 'self-start')}>
              All live vehicles
            </Link>
          </>
        ) : (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        )}
      </div>
    )
  }

  const doc = q.data
  const v = doc.data
  const point = v.latitude !== null && v.longitude !== null ? { latitude: v.latitude, longitude: v.longitude } : null
  return (
    <>
      <div className="grid border-b border-border lg:grid-cols-12">
        <header className="flex flex-col gap-4 p-4 sm:p-8 lg:col-span-7 lg:border-r lg:border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label flex items-center gap-2">
              <ModeTag mode={v.mode} /> · {v.providers.map((p) => PROVIDER_LABEL[p.provider]).join(' + ')}
            </p>
            <FreshnessIndicator freshness={doc.freshness} error={q.isError} />
          </div>
          <h1 className="font-pixel text-5xl leading-none sm:text-6xl">{v.label}</h1>
          {(v.origin || v.destination) && (
            <p className="font-mono text-sm">
              {stopName(v.origin)} → {stopName(v.destination)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={v.status} />
            <IdentityBadge identity={v.identity} />
          </div>
          {v.identityNote && <p className="max-w-prose font-mono text-xs text-muted-foreground">{v.identityNote}</p>}
          <Warnings warnings={doc.warnings} />
          <div className="flex flex-wrap gap-2">
            {v.rail && (
              <Link to="/transport/trains/$date/$number" params={{ date: v.rail.departureDate, number: String(v.rail.trainNumber) }} className={buttonVariants({ variant: 'outline' })}>
                Full timetable
              </Link>
            )}
            {v.routeId && isHslId(v.routeId) && (
              <Link to="/routes/$id" params={{ id: v.routeId }} className={buttonVariants({ variant: 'outline' })}>
                Route {v.routeName}
              </Link>
            )}
            <Link to="/transport" search={{ selected: v.id }} className={buttonVariants({ variant: 'outline' })}>
              On the live map
            </Link>
            <Link to="/agent" search={{ path: doc.url }} className={buttonVariants({ variant: 'default' })}>
              Agent representation
            </Link>
          </div>
        </header>
        {point ? (
          <div className="relative min-h-[320px] lg:col-span-5 max-lg:border-t max-lg:border-border">
            <TransitMap
              className="absolute inset-0"
              vehicles={[v]}
              selectedId={v.id}
              lines={route.lines}
              linesInferred={route.basis === 'track' || route.basis === 'approximate'}
              stops={stopIds ? (tripStops.data?.data ?? null) : null}
              onSelectStop={(stopId) => void navigate({ to: '/stops/$id', params: { id: stopId } })}
              fitTo={route.lines?.[0] ?? null}
              initialCenter={[point.longitude, point.latitude]}
              initialZoom={13}
              label={`Position and route of ${v.label}`}
            />
            {route.basis && <p className="absolute bottom-2 left-2 z-10 border border-border bg-popover px-2 py-1 font-mono text-meta">{ROUTE_NOTE_SHORT[route.basis]}</p>}
          </div>
        ) : (
          <div className="grid min-h-[200px] place-items-center bg-muted p-8 font-mono text-xs lg:col-span-5 max-lg:border-t max-lg:border-border">No valid position reported.</div>
        )}
      </div>
      <div className="grid grid-cols-2 border-b border-border sm:grid-cols-4 [&>*]:border-border [&>*:not(:last-child)]:border-r max-sm:[&>*:nth-child(-n+2)]:border-b">
        <Stat label="Speed" value={formatSpeed(v.speedKmh)} pixel hint={v.speedKmh === null ? 'not reported' : 'km/h'} />
        <Stat label="Delay" value={v.delaySeconds === null ? '—' : formatDelay(v.delaySeconds)} pixel accent={v.status === 'delayed'} hint={v.delaySeconds === null ? 'not reported by the provider' : 'vs schedule'} />
        <Stat label="Heading" value={compass(v.headingDegrees)} hint={v.headingDegrees === null ? 'not reported' : 'provider bearing'} />
        <Stat label="Occupancy" value={v.occupancy ? OCCUPANCY_LABEL[v.occupancy] : '—'} hint={v.occupancy ? 'HSL' : 'not reported'} />
      </div>
      <TripStops vehicle={v} />
      <div className="grid gap-8 p-4 sm:p-8 lg:grid-cols-2">
        <section>
          <SectionLabel>Trip</SectionLabel>
          <dl className="mt-3 grid grid-cols-[9rem_1fr] gap-y-1.5 font-mono text-xs">
            <dt className="text-muted-foreground">Mode</dt>
            <dd>{modeLabel(v.mode)}</dd>
            <dt className="text-muted-foreground">Route</dt>
            <dd>{v.routeName ?? '—'}</dd>
            <dt className="text-muted-foreground">Trip start</dt>
            <dd>{v.trip ? `${v.trip.startDate ?? '?'} ${v.trip.startTime ?? ''}` : '—'}</dd>
            <dt className="text-muted-foreground">Direction</dt>
            <dd>{v.trip?.directionId ?? '—'}</dd>
            <dt className="text-muted-foreground">Next stop</dt>
            <dd>
              {v.nextStop && isHslId(v.nextStop.id) ? (
                <Link to="/stops/$id" params={{ id: v.nextStop.id }} className="underline underline-offset-2">
                  {stopName(v.nextStop)}
                </Link>
              ) : (
                stopName(v.nextStop)
              )}
              {v.nextStopStatus ? ` (${v.nextStopStatus.replace(/_/g, ' ')})` : ''}
            </dd>
            <dt className="text-muted-foreground">Vehicle number</dt>
            <dd>{v.vehicleNumber ?? '—'}</dd>
            <dt className="text-muted-foreground">Operator</dt>
            <dd>{v.operator ?? '—'}</dd>
            <dt className="text-muted-foreground">Observed</dt>
            <dd>
              {formatClock(v.observedAt)} ({formatAge(v.observedAt, now)}){v.stale ? ' · stale' : ''}
            </dd>
          </dl>
        </section>
        <section>
          <SectionLabel>Provider records</SectionLabel>
          <Table className="mt-3">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col">Provider</TableHead>
                <TableHead scope="col">Record</TableHead>
                <TableHead scope="col">Observed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {v.providers.map((p) => (
                <TableRow key={p.provider + p.id}>
                  <TableCell>{PROVIDER_LABEL[p.provider]}</TableCell>
                  <TableCell className="font-mono">{p.id}</TableCell>
                  <TableCell className="tabular-nums">{formatClock(p.observedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-2 font-mono text-meta text-muted-foreground">
            A commuter train is merged only when both providers report the same line and scheduled departure; position is used only to reject a match.
          </p>
          {routeDoc.data && (
            <>
              <SectionLabel className="mt-8">Service alerts on this route</SectionLabel>
              <AlertList alerts={routeDoc.data.data.alerts} empty="No active alerts for this route." />
            </>
          )}
        </section>
      </div>
    </>
  )
}

const TRIP_SOURCE = {
  digitraffic: 'Digitraffic timetable: actual times where reported, live estimates otherwise.',
  'hsl-trip-updates': 'HSL trip update: predicted or actual times. HSL’s realtime feed has no scheduled times or delays.',
} as const

function TripStops({ vehicle: v }: { vehicle: VehicleDetail }) {
  const stops = v.tripStops
  const scroller = useRef<HTMLDivElement>(null)
  // Start the list at the vehicle, with the stop before it in view. Once per trip, so polling never moves it.
  const tripKey = stops?.length ? `${v.id} ${v.trip?.startDate} ${v.trip?.startTime}` : null
  useEffect(() => {
    const row = scroller.current?.querySelector<HTMLElement>('[aria-current=step]')
    // Already visible: stay at the top, so the column headings show.
    if (row && row.offsetTop + row.offsetHeight > scroller.current!.clientHeight) scroller.current!.scrollTop = row.offsetTop - 3 * row.offsetHeight
  }, [tripKey])
  if (!stops?.length) {
    return (
      <section className="border-b border-border p-4 sm:p-8">
        <SectionLabel>Stops of this trip</SectionLabel>
        <p className="mt-3 font-mono text-xs">No provider lists the stops of this trip now.</p>
      </section>
    )
  }
  const next = stops.findIndex((s) => s.state === 'next')
  /** The line from stop `i` to the one after it. */
  const track = (i: number): TimelineTrack | undefined => {
    if (i < 0 || i >= stops.length - 1) return undefined
    if (stops[i + 1]!.state === 'passed') return 'passed'
    return i + 1 === next && stops[i]!.state === 'passed' ? 'active' : 'ahead'
  }
  const scheduled = stops.some((s) => s.scheduledAt !== null)
  return (
    <section className="border-b border-border p-4 sm:p-8">
      <SectionLabel>Stops of this trip</SectionLabel>
      {v.tripStopsSource && <p className="mt-2 font-mono text-meta text-muted-foreground">{TRIP_SOURCE[v.tripStopsSource]} Finnish local time.</p>}
      <div ref={scroller} className="relative mt-4 max-h-[28rem] overflow-y-auto" tabIndex={0} role="region" aria-label="Stops of this trip">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col" className="pl-9 max-sm:pl-9">Stop</TableHead>
              {scheduled && <TableHead scope="col">Scheduled</TableHead>}
              <TableHead scope="col">Actual or estimate</TableHead>
              {scheduled && <TableHead scope="col">Delay</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {stops.map((s, i) => (
              <TripStopRow key={s.sequence} stop={s} before={track(i - 1)} after={track(i)} scheduled={scheduled} />
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  )
}

function TripStopRow({ stop: s, before, after, scheduled }: { stop: TripStop; before?: TimelineTrack; after?: TimelineTrack; scheduled: boolean }) {
  const passed = s.state === 'passed'
  const current = s.state === 'next'
  return (
    <TableRow aria-current={current ? 'step' : undefined} className={cn(passed && 'text-muted-foreground', current && 'bg-muted text-foreground')}>
      <TableHead scope="row" className={cn('relative h-8 py-1.5 pl-9 font-mono text-xs normal-case whitespace-normal max-sm:pl-9', passed ? 'text-muted-foreground' : 'text-foreground')}>
        <TimelineStop state={s.cancelled ? 'cancelled' : current ? 'current' : passed ? 'passed' : 'ahead'} before={before} after={after} />
        <Link to="/stops/$id" params={{ id: s.stop.id }} className="hover:underline">
          {stopName(s.stop)}
        </Link>{' '}
        <span className="text-muted-foreground">{s.stop.code}</span>
        {s.cancelled && <span className="ml-1 uppercase">cancelled</span>}
        {passed && !s.cancelled && <span className="sr-only">, passed</span>}
        {current && <Badge className="ml-2 h-4 px-1">Next</Badge>}
      </TableHead>
      {scheduled && <TableCell className="tabular-nums">{formatTime(s.scheduledAt)}</TableCell>}
      <TableCell className="tabular-nums">{formatTime(s.estimatedAt)}</TableCell>
      {scheduled && <TableCell className={cn('tabular-nums', (s.delaySeconds ?? 0) >= 180 && 'text-status-delayed')}>{s.delaySeconds === null ? '—' : formatDelay(s.delaySeconds)}</TableCell>}
    </TableRow>
  )
}
