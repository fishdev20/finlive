import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from '@tanstack/react-router'
import { ApiRequestError, queries } from '@/lib/api'
import { OCCUPANCY_LABEL, PROVIDER_LABEL, compass, formatAge, formatClock, formatDelay, formatSpeed, modeLabel, stopName } from '@/lib/format'
import { useNow } from '@/lib/use-now'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ErrorState, FreshnessIndicator, PixelLoader, SectionLabel, Stat, StatusBadge } from '@/components/status'
import { TransitMap } from '@/features/map/transit-map'
import { IdentityBadge, ModeTag, Warnings } from './common'
import { isHslId } from './derived-heading'

export function VehiclePage() {
  const { id } = useParams({ from: '/transport/vehicles/$id' })
  const q = useQuery(queries.vehicle(id))
  const now = useNow(1000)

  if (q.isPending) return <PixelLoader label="Loading vehicle" className="p-8" />
  if (q.isError) {
    const gone = q.error instanceof ApiRequestError && (q.error.status === 404 || q.error.status === 400)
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
            <FreshnessIndicator freshness={doc.freshness} />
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
            <Link to="/agent" search={{ path: doc.url }} className={buttonVariants({ variant: 'outline' })}>
              Agent representation
            </Link>
          </div>
        </header>
        {point ? (
          <TransitMap className="min-h-[260px] lg:col-span-5 max-lg:border-t max-lg:border-border" vehicles={[v]} selectedId={v.id} point={null} initialCenter={[point.longitude, point.latitude]} initialZoom={13} interactive={false} label={`Position of ${v.label}`} />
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
        </section>
      </div>
    </>
  )
}
