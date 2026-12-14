import { useDeferredValue, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import type { TransportMode } from '@shared/domain'
import { isGone, queries } from '@/lib/api'
import { MODE_PLURAL, formatTime, modeLabel, stopName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ErrorState, FreshnessIndicator, SectionLabel, Stat } from '@/components/status'
import { RoutePageSkeleton } from '@/components/page-skeletons'
import { RouteCardsSkeleton } from '@/components/skeletons'
import { TransitMap, type LonLat } from '@/features/map/transit-map'
import { ModeGlyph, ModeTag, Warnings } from './common'
import { AlertList } from './disruptions-page'

const MODES: TransportMode[] = ['metro', 'tram', 'train', 'bus', 'ferry']

export function RoutesPage() {
  const [mode, setMode] = useState<TransportMode | 'all'>('all')
  const [text, setText] = useState('')
  const search = useDeferredValue(text.trim())
  const q = useQuery(queries.routes({ mode: mode === 'all' ? undefined : mode, search: search || undefined, limit: 500 }))
  return (
    <>
      <header className="flex flex-col gap-4 border-b border-border p-4 sm:p-8">
        <div>
          <p className="label">HSL · static GTFS</p>
          <h1 className="mt-2 font-pixel text-5xl leading-none sm:text-6xl">Routes</h1>
        </div>
        <p className="max-w-prose text-sm">Bus, tram, metro, commuter-train and ferry routes in the Helsinki region. National long-distance trains have no routes in Digitraffic; see the live train map.</p>
        <div className="flex flex-wrap items-end gap-4">
          <div className="grid gap-1 max-sm:w-full">
            <Label htmlFor="route-search" className="text-caption text-muted-foreground uppercase">
              Search
            </Label>
            <Input id="route-search" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="550, M1, Kamppi" className="h-9 sm:w-56" />
          </div>
          <ToggleGroup variant="outline" size="lg" spacing={1} className="flex-wrap" aria-label="Mode" value={[mode]} onValueChange={([m]) => setMode((m as TransportMode | undefined) ?? 'all')}>
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            {MODES.map((m) => (
              <ToggleGroupItem key={m} value={m} className="gap-1.5">
                <ModeGlyph mode={m} /> {MODE_PLURAL[m]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </header>
      <div className="p-4 sm:p-8">
        {q.isPending && <RouteCardsSkeleton />}
        {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
        {q.data && (
          <>
            <p className="mb-3 font-mono text-xs text-muted-foreground">
              {q.data.summary.matched} routes{q.data.summary.matched > q.data.summary.returned ? `, showing ${q.data.summary.returned}` : ''}
            </p>
            <ul className="grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
              {q.data.data.map((r) => (
                <li key={r.id} className="bg-background">
                  <Link to="/routes/$id" params={{ id: r.id }} className="flex items-center gap-3 px-3 py-2 hover:bg-foreground hover:text-background">
                    <ModeGlyph mode={r.mode} />
                    <span className="w-14 shrink-0 font-pixel text-xl leading-none">{r.shortName}</span>
                    <span className="truncate text-sm">{r.longName ?? ''}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  )
}

export function RoutePage() {
  const { id } = useParams({ from: '/routes/$id' })
  const q = useQuery(queries.route(id))
  const vehicles = useQuery({ ...queries.vehicles({ route: id, limit: 500 }), enabled: q.isSuccess })
  const [patternIdx, setPatternIdx] = useState(0)

  const patterns = useMemo(() => q.data?.data.patterns ?? [], [q.data])
  const pattern = patterns[Math.min(patternIdx, Math.max(0, patterns.length - 1))]
  const lines = useMemo<LonLat[][]>(() => {
    if (!pattern?.coordinates) return []
    return [pattern.coordinates, ...patterns.filter((p) => p !== pattern && p.coordinates).map((p) => p.coordinates!)]
  }, [patterns, pattern])
  // Stop coordinates come from the stops resource (route patterns carry stop references only).
  const routeStops = useQuery({ ...queries.stops({ route: id, limit: 1000 }), enabled: q.isSuccess })
  const stopsOnMap = useMemo(() => {
    if (!pattern || !routeStops.data) return []
    const onPattern = new Set(pattern.stops.map((s) => s.id))
    return routeStops.data.data.filter((s) => onPattern.has(s.id)).map((s) => ({ id: s.id, name: s.name, longitude: s.longitude, latitude: s.latitude }))
  }, [pattern, routeStops.data])
  const navigate = useNavigate()

  if (q.isPending) return <RoutePageSkeleton />
  // A failed refresh keeps what is already shown; only a missing item replaces it.
  if (!q.data || isGone(q.error)) {
    const gone = isGone(q.error)
    return (
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-8">
        <p className="label">Route {id}</p>
        {gone ? <h1 className="font-pixel text-4xl">Unknown route</h1> : <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      </div>
    )
  }
  const doc = q.data
  const r = doc.data
  return (
    <>
      <div className="grid border-b border-border lg:grid-cols-12">
        <header className="flex flex-col gap-4 p-4 sm:p-8 lg:col-span-5 lg:border-r lg:border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label flex items-center gap-2">
              <ModeTag mode={r.mode} /> · HSL
            </p>
            <FreshnessIndicator freshness={doc.freshness} error={q.isError} />
          </div>
          <h1 className="font-pixel text-6xl leading-none">{r.shortName}</h1>
          {r.longName && <p className="text-sm">{r.longName}</p>}
          <Warnings warnings={doc.warnings} />
          <div className="flex flex-wrap gap-2">
            <Link to="/transport" search={{ route: r.id }} className={buttonVariants({ variant: 'outline' })}>
              Live vehicles on {r.shortName}
            </Link>
            <Link to="/agent" search={{ path: doc.url }} className={buttonVariants({ variant: 'outline' })}>
              Agent representation
            </Link>
          </div>
          {patterns.length > 1 && (
            <fieldset>
              <legend className="label">Pattern</legend>
              <ToggleGroup variant="outline" size="sm" spacing={1} className="mt-1 flex-wrap" aria-label="Pattern" value={[String(patternIdx)]} onValueChange={([v]) => v !== undefined && setPatternIdx(Number(v))}>
                {patterns.map((p, i) => (
                  <ToggleGroupItem key={p.id} value={String(i)} className="normal-case tracking-normal">
                    → {p.headsign ?? `direction ${p.directionId}`}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </fieldset>
          )}
        </header>
        <TransitMap
          className="min-h-[360px] lg:col-span-7 max-lg:border-t max-lg:border-border"
          vehicles={vehicles.data?.data}
          lines={lines}
          stops={stopsOnMap}
          onSelectStop={(stopId) => void navigate({ to: '/stops/$id', params: { id: stopId } })}
          fitTo={pattern?.coordinates ?? null}
          initialCenter={[24.94, 60.19]}
          initialZoom={10}
          label={`Map of route ${r.shortName}`}
        />
      </div>
      <div className="grid grid-cols-3 border-b border-border [&>*:not(:last-child)]:border-r [&>*]:border-border">
        <Stat label="Live vehicles" value={doc.summary.activeVehicles ?? '—'} pixel hint={doc.summary.activeVehicles === null ? 'realtime unavailable' : 'with a position now'} />
        <Stat label="Patterns" value={doc.summary.patterns} pixel hint="main variants" />
        <Stat label="Active alerts" value={doc.summary.activeAlerts} pixel accent={doc.summary.activeAlerts > 0} />
      </div>
      <div className="grid gap-8 p-4 sm:p-8 lg:grid-cols-2">
        <section>
          <SectionLabel>Stops{pattern ? ` → ${pattern.headsign ?? ''}` : ''}</SectionLabel>
          {pattern ? (
            <ol className="mt-3 font-mono text-xs">
              {pattern.stops.map((s, i) => (
                <li key={`${s.id}-${i}`} className="flex gap-3 border-b border-border-subtle py-1">
                  <span className="w-6 text-right text-muted-foreground tabular-nums">{i + 1}</span>
                  <Link to="/stops/$id" params={{ id: s.id }} className="hover:underline">
                    {stopName(s)}
                  </Link>
                  <span className="ml-auto text-muted-foreground">{s.code}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-3 font-mono text-xs">No stop pattern available.</p>
          )}
          {pattern && (
            <p className="mt-2 font-mono text-meta text-muted-foreground">
              {pattern.trips ?? '?'} scheduled trips in the feed period · geometry: {pattern.geometrySource === 'provider-shape' ? 'HSL published shape' : 'none'}
            </p>
          )}
        </section>
        <section>
          <SectionLabel>Service alerts</SectionLabel>
          <AlertList alerts={r.alerts} empty="No active alerts for this route." />
          <SectionLabel className="mt-8">
            Live vehicles
          </SectionLabel>
          {vehicles.data && vehicles.data.data.length === 0 && <p className="mt-3 font-mono text-xs">None reporting now.</p>}
          <ul className="mt-3 font-mono text-xs">
            {vehicles.data?.data.map((v) => (
              <li key={v.id} className="flex items-center gap-3 border-b border-border-subtle py-1">
                <ModeGlyph mode={v.mode} status={v.status} />
                <Link to="/transport/vehicles/$id" params={{ id: v.id }} className="hover:underline">
                  {v.vehicleNumber ?? v.id}
                </Link>
                {v.destination && <span className="truncate">→ {stopName(v.destination)}</span>}
                <span className={cn('ml-auto tabular-nums text-muted-foreground')}>{formatTime(v.observedAt)}</span>
              </li>
            ))}
          </ul>
          {r.mode && <p className="mt-2 font-mono text-meta text-muted-foreground">{modeLabel(r.mode)} delays are not in HSL realtime feeds; see stop departures.</p>}
        </section>
      </div>
    </>
  )
}
