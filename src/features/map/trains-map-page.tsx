import { useDeferredValue, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { AnimatePresence } from 'motion/react'
import { PanelLeftClose, PanelLeftOpen, Pause, Play, RefreshCw, X } from 'lucide-react'
import { MAX_TRAINS_LIMIT, OperationalStatus, type TrainsQueryInput, type Vehicle } from '@shared/domain'
import { queries } from '@/lib/api'
import { buildRailGraph, routeAlongTrack, type LonLat } from '@shared/rail-route'
import { useExplorer, parseTrainId } from '@/lib/store'
import { STATUS_LABEL, formatAge, formatClock, formatCoord, formatDelay, formatTime, stationName, trainLabel } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Button, buttonVariants } from '@/components/ui/button'
import { CardAction, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ErrorState, FreshnessIndicator, PixelLoader, StatusBadge, StatusGlyph } from '@/components/status'
import { useNow } from '@/lib/use-now'
import { DetailsPanel, ListPanel } from './explorer-panel'
import { useListDrawer } from './use-list-drawer'
import { RailMap } from './rail-map'
import { RouteKey } from './route-key'

const STATUS_OPTIONS = ['all', ...OperationalStatus.options] as const

export function TrainsMapPage() {
  const { filters, setFilters, resetFilters, selectedTrainId, selectTrain, selectedStation, selectStation, sidebarOpen, setSidebarOpen, live, setLive, showStations, setShowStations } =
    useExplorer()
  const queryClient = useQueryClient()
  const search = useDeferredValue(filters.search.trim())
  const fullscreenRef = useRef<HTMLDivElement>(null)
  /** Small screens only: filters other than the search start collapsed so the list has room. */
  const [filtersOpen, setFiltersOpen] = useState(false)

  // Filtering happens on the server, with the same code path agents use.
  const query: TrainsQueryInput = {
    search: search.length ? search : undefined,
    trainType: filters.trainTypes.length ? filters.trainTypes.join(',') : undefined,
    status: filters.status === 'all' ? undefined : filters.status,
    minSpeed: filters.minSpeed ?? undefined,
    maxSpeed: filters.maxSpeed ?? undefined,
    limit: MAX_TRAINS_LIMIT,
  }
  const trains = useQuery(queries.trains(query, live))
  const network = useQuery({ ...queries.network(), refetchInterval: live ? 15_000 : false })
  const stations = useQuery(queries.stations())
  const allStations = useQuery({ ...queries.allStations(), enabled: Boolean(selectedTrainId) })

  const vehicles = trains.data?.data
  // Keep showing the last known record of a selected train that is filtered out or briefly missing.
  const found = vehicles?.find((v) => v.id === selectedTrainId) ?? null
  const [lastSelected, setLastSelected] = useState<Vehicle | null>(null)
  if (found && found !== lastSelected) setLastSelected(found)
  const selected = found ?? (lastSelected?.id === selectedTrainId ? lastSelected : null)

  const selectedIds = selectedTrainId ? parseTrainId(selectedTrainId) : null
  const trainDetail = useQuery({ ...queries.train(selectedIds?.date ?? '', selectedIds?.number ?? ''), enabled: Boolean(selectedIds) })

  // Selected route along the real track: every operating point the train passes, map-matched
  // onto the Digitraffic centreline network. Falls back to straight stop-to-stop lines if the
  // network asset is unavailable.
  const railNetwork = useQuery({ ...queries.railNetwork(), enabled: Boolean(selectedTrainId) })
  const railGraph = useMemo(() => (railNetwork.data ? buildRailGraph(railNetwork.data) : null), [railNetwork.data])
  // Keyed on the route itself, not the whole response: the detail refetches every 20 s, and TanStack
  // Query keeps the same routeStations array reference while it is unchanged, so matching runs once per train.
  const routeStations = trainDetail.data?.data.routeStations
  const stopKey = trainDetail.data?.data.timetable.map((e) => e.station.code).join(' ')
  const routeResult = useMemo(() => {
    const all = allStations.data?.data
    if (!routeStations || !all) return null
    const byCode = new Map(all.map((s) => [s.code, [s.longitude, s.latitude] as LonLat]))
    if (railGraph) {
      const points = routeStations.map((c) => byCode.get(c)).filter((p): p is LonLat => Boolean(p))
      const r = routeAlongTrack(railGraph, points)
      return { coordinates: r.coordinates, alongTrack: r.unmatchedLegs === 0 }
    }
    if (!railNetwork.isError || !stopKey) return null
    const stops = stopKey.split(' ').filter((c, i, arr) => i === 0 || c !== arr[i - 1])
    return { coordinates: stops.map((c) => byCode.get(c)).filter((p): p is LonLat => Boolean(p)), alongTrack: false }
  }, [routeStations, stopKey, allStations.data, railGraph, railNetwork.isError])
  const route = routeResult?.coordinates ?? null

  // 'unknown' groups trains without a type; it is not a filterable value.
  const types = (network.data?.data.byType ?? []).filter((t) => t.trainType !== 'unknown')
  const activeFilters =
    filters.search || filters.trainTypes.length || filters.status !== 'all' || filters.minSpeed !== null || filters.maxSpeed !== null

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['trains'] })
    void queryClient.invalidateQueries({ queryKey: ['network'] })
  }

  const { list, style } = useListDrawer(sidebarOpen, setSidebarOpen, Boolean(selected || selectedStation))

  return (
    <div ref={fullscreenRef} style={style} className="relative isolate flex h-[calc(100svh-3rem-1px)] shrink-0 overflow-hidden bg-background">
      {/* Sidebar */}
      <ListPanel
        id="map-sidebar"
        label="Filters and train list"
        title="Live trains"
        className="w-[340px]"
        open={sidebarOpen}
        list={list}
        status={
          trains.data ? (
            <>
              <span className="text-foreground tabular-nums" data-testid="vehicle-count">
                {trains.data.summary.matched}
              </span>{' '}
              shown of {trains.data.summary.activeVehicles} moving
            </>
          ) : (
            ' '
          )
        }
        actions={
          <>
            <Button size="icon-sm" variant="outline" onClick={refresh} aria-label="Refresh now" title="Refresh now">
              <RefreshCw className={cn(trains.isFetching && 'motion-safe:animate-spin')} />
            </Button>
            <Toggle
              variant="outline"
              className="size-8"
              pressed={!live}
              onPressedChange={(paused) => setLive(!paused)}
              aria-label={live ? 'Pause live updates' : 'Resume live updates'}
              title={live ? 'Pause' : 'Resume'}
            >
              {live ? <Pause /> : <Play />}
            </Toggle>
          </>
        }
      >
        <FreshnessIndicator freshness={trains.data?.freshness} error={trains.isError} paused={!live} className="border-b border-border px-3 py-2" />

        {/* Filters */}
        <div className="flex flex-col gap-3 border-b border-border px-3 py-3">
          <div className="grid gap-1">
            <Label htmlFor="train-search" className="label max-md:sr-only">
              Search
            </Label>
            <div className="flex gap-2">
              <Input
              id="train-search"
              type="search"
              value={filters.search}
              onChange={(e) => setFilters({ search: e.target.value })}
              placeholder="Train no., IC 27, line P, station…"
              className="h-9 flex-1 pointer-coarse:h-10"
            />
              <Button
                variant="outline"
                className="md:hidden"
                aria-expanded={filtersOpen}
                aria-controls="explorer-filters"
                onClick={() => setFiltersOpen(!filtersOpen)}
              >
                Filters{activeFilters ? ' •' : ''}
              </Button>
            </div>
          </div>
          <div id="explorer-filters" className={cn('space-y-3', !filtersOpen && 'max-md:hidden')}>
            <fieldset>
              <legend className="label">Train type</legend>
              {types.length === 0 && <span className="mt-1 block font-mono text-meta text-muted-foreground">—</span>}
              <ToggleGroup
                multiple
                variant="outline"
                size="sm"
                spacing={1}
                className="mt-1 flex-wrap"
                aria-label="Train type"
                value={filters.trainTypes}
                onValueChange={(trainTypes) => setFilters({ trainTypes })}
              >
                {types.map((t) => (
                  <ToggleGroupItem key={t.trainType} value={t.trainType} className="normal-case tracking-normal">
                    {t.trainType} <span className="text-muted-foreground group-aria-pressed/toggle:text-background/70">{t.count}</span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </fieldset>
            <fieldset>
              <legend className="label">Delay status</legend>
              <ToggleGroup
                size="sm"
                spacing={0}
                className="mt-1 grid w-full grid-cols-5 border border-border"
                aria-label="Delay status"
                value={[filters.status]}
                onValueChange={([status]) => setFilters({ status: (status as typeof filters.status | undefined) ?? 'all' })}
              >
                {STATUS_OPTIONS.map((s) => (
                  <ToggleGroupItem key={s} value={s} className="border-border px-1 text-meta not-last:border-r">
                    {s === 'all' ? 'All' : STATUS_LABEL[s].replace('Cancelled', 'Canc.')}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </fieldset>
            <fieldset className="grid grid-cols-2 gap-2">
              <legend className="label col-span-2">Speed km/h</legend>
              {(['minSpeed', 'maxSpeed'] as const).map((k) => (
                <Label key={k} className="gap-1 text-meta">
                  {k === 'minSpeed' ? 'Min' : 'Max'}
                  <Input
                    type="number"
                    min={0}
                    max={400}
                    step={10}
                    inputMode="numeric"
                    value={filters[k] ?? ''}
                    onChange={(e) => setFilters({ [k]: e.target.value === '' ? null : Math.max(0, Math.min(400, Number(e.target.value))) })}
                    className="tabular-nums"
                  />
                </Label>
              ))}
            </fieldset>
            <div className="flex items-center justify-between">
              <Label className="text-meta pointer-coarse:min-h-9">
                <Checkbox checked={showStations} onCheckedChange={setShowStations} />
                Show stations
              </Label>
              {activeFilters ? (
                <Button variant="link" size="xs" className="font-mono text-meta uppercase" onClick={resetFilters}>
                  Reset filters
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        {/* Keyboard-accessible list: the map canvas itself is not focusable per train. */}
        <ScrollArea className="min-h-0 flex-1">
          {trains.isPending && <PixelLoader label="Loading trains" className="p-3" />}
          {trains.isError && !trains.data && <ErrorState error={trains.error} onRetry={() => void trains.refetch()} className="m-3" />}
          {vehicles && vehicles.length === 0 && <p className="p-3 font-mono text-xs">No trains match these filters.</p>}
          <ul aria-label="Trains">
            {vehicles?.map((v) => (
              <li key={v.id}>
                <Button
                  variant="ghost"
                  onClick={() => selectTrain(v.id === selectedTrainId ? null : v.id)}
                  aria-pressed={v.id === selectedTrainId}
                  className={cn(
                    'grid h-auto w-full grid-cols-[auto_4.5rem_1fr_auto] justify-stretch gap-2 border-x-0 border-t-0 border-b-border-subtle px-3 py-1.5 text-left font-mono font-normal normal-case tracking-normal pointer-coarse:min-h-11',
                    v.id === selectedTrainId && 'bg-primary text-primary-foreground hover:bg-primary aria-pressed:bg-primary',
                  )}
                >
                  <StatusGlyph status={v.status} className={cn(v.id === selectedTrainId && 'border-current')} />
                  <span className="truncate font-medium">{trainLabel(v.trainType, v.vehicleNumber)}</span>
                  <span className="truncate opacity-70">
                    {v.commuterLine ? `${v.commuterLine} · ` : ''}
                    {v.origin?.code ?? '?'} → {v.destination?.code ?? '?'}
                  </span>
                  <span className={cn('tabular-nums', v.status === 'delayed' && v.id !== selectedTrainId && 'text-status-delayed')}>
                    {v.delaySeconds === null ? '—' : formatDelay(v.delaySeconds).replace('On time', '0')}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </ScrollArea>
      </ListPanel>

      {/* Map */}
      <section aria-label="Map" className="relative min-h-0 flex-1 max-md:mb-(--drawer-space)">
        <RailMap
          className="absolute inset-0"
          vehicles={vehicles}
          stations={stations.data?.data}
          showStations={showStations}
          selectedId={selectedTrainId}
          route={route}
          onSelectVehicle={selectTrain}
          onSelectStation={selectStation}
          fullscreenContainer={fullscreenRef}
        />
        <Button
          size="icon-sm"
          variant="outline"
          className="absolute top-2 left-2 z-10 bg-popover"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-controls="map-sidebar"
          aria-expanded={sidebarOpen}
          aria-label={sidebarOpen ? 'Hide list' : 'Show list'}
        >
          {sidebarOpen ? <PanelLeftClose className="max-md:-rotate-90" /> : <PanelLeftOpen className="max-md:-rotate-90" />}
        </Button>
        {!sidebarOpen && trains.data && (
          <div className="absolute top-2 left-12 z-10 border pointer-coarse:left-14 border-border bg-popover px-2 py-1 font-mono text-meta">
            {trains.data.summary.matched} trains · <FreshnessIndicator freshness={trains.data.freshness} compact className="inline-flex" />
          </div>
        )}
        <Legend />
      </section>
      <AnimatePresence>
        {selected && <VehiclePanel key="vehicle" vehicle={selected} onClose={() => selectTrain(null)} routeShown={route?.length ? (routeResult!.alongTrack ? 'track' : 'approximate') : null} />}
        {selectedStation && !selected && (
          <StationPanel key="station" code={selectedStation} name={stations.data?.data.find((s) => s.code === selectedStation)?.name} onClose={() => selectStation(null)} />
        )}
      </AnimatePresence>
    </div>
  )
}

function Legend() {
  // Collapsed by default on small screens, where it would cover most of the map.
  const [open, setOpen] = useState(() => typeof window === 'undefined' || window.matchMedia('(min-width: 768px)').matches)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="absolute bottom-2 left-2 z-10 border border-border bg-popover text-popover-foreground font-mono text-meta">
      <CollapsibleTrigger
        render={<Button variant="ghost" size="xs" className="w-full justify-between gap-4 aria-expanded:bg-transparent" />}
      >
        Legend <span aria-hidden>{open ? '−' : '+'}</span>
      </CollapsibleTrigger>
      <CollapsibleContent render={<ul className="space-y-1 border-t border-border px-2 py-1.5" />}>
        {(['on_time', 'delayed', 'unknown', 'cancelled'] as const).map((s) => (
          <li key={s} className="flex items-center gap-2">
            <StatusGlyph status={s} /> {STATUS_LABEL[s]}
            {s === 'delayed' && <span className="text-muted-foreground">≥ 3 min</span>}
          </li>
        ))}
        <li className="flex items-center gap-2">
          <StatusGlyph status="on_time" selected /> Selected
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block size-2.5 rounded-full border border-foreground" /> Station
        </li>
        <li className="flex items-center gap-2">
          <RouteKey dashed /> Route (along track)
        </li>
      </CollapsibleContent>
    </Collapsible>
  )
}

function VehiclePanel({ vehicle: v, onClose, routeShown }: { vehicle: Vehicle; onClose: () => void; routeShown: 'track' | 'approximate' | null }) {
  const now = useNow(1000)
  const detailPath = v.departureDate ? `/transport/trains/${v.departureDate}/${v.vehicleNumber}` : null
  return (
    <DetailsPanel label={`Train ${trainLabel(v.trainType, v.vehicleNumber)}`} testId="vehicle-panel" className="w-[300px]" onClose={onClose}>
      {(close) => (
        <>
      <CardHeader className="border-b border-border p-3">
        <p className="label">{v.trainCategory ?? 'Train'} · {v.operator?.toUpperCase() ?? '—'}</p>
        <CardTitle className="font-pixel text-3xl leading-none">
          <h2>{trainLabel(v.trainType, v.vehicleNumber)}</h2>
        </CardTitle>
        {v.commuterLine && <p className="font-mono text-xs">Line {v.commuterLine}</p>}
        <CardAction>
          <Button size="icon-xs" variant="ghost" onClick={close} aria-label="Close train details">
            <X />
          </Button>
        </CardAction>
      </CardHeader>
      <dl className="grid grid-cols-2 border-b border-border font-mono text-xs [&>div]:border-border [&>div]:p-2.5 [&>div:nth-child(odd)]:border-r [&>div:nth-child(-n+2)]:border-b">
        <div>
          <dt className="label">Speed</dt>
          <dd className="font-pixel text-2xl">{v.speedKmh ?? '—'}<span className="ml-1 font-mono text-meta">km/h</span></dd>
        </div>
        <div>
          <dt className="label">Delay</dt>
          <dd className={cn('font-pixel text-2xl', v.status === 'delayed' && 'text-status-delayed')}>{v.delaySeconds === null ? '—' : formatDelay(v.delaySeconds).replace(' min', 'm')}</dd>
        </div>
        <div>
          <dt className="label">Status</dt>
          <dd className="mt-1"><StatusBadge status={v.status} /></dd>
        </div>
        <div>
          <dt className="label">Next stop</dt>
          <dd className="mt-1 truncate">{stationName(v.nextStation)}</dd>
        </div>
      </dl>
      <CardContent className="space-y-1.5 p-3 font-mono text-xs">
        <p>
          {stationName(v.origin)} → {stationName(v.destination)}
        </p>
        <p className="text-muted-foreground">{formatCoord(v.latitude, v.longitude)}</p>
        <p className="text-muted-foreground">
          Observed {formatClock(v.observedAt)} ({formatAge(v.observedAt, now)}){v.stale && <span className="text-health-stale"> · stale position</span>}
        </p>
        {routeShown === 'track' && <p className="text-muted-foreground">Yellow dashes: scheduled route along the track.</p>}
        {routeShown === 'approximate' && (
          <p className="text-muted-foreground">Yellow dashes: scheduled route; parts without track data are drawn straight.</p>
        )}
      </CardContent>
      {detailPath && (
        <CardFooter className="grid grid-cols-2 border-border bg-transparent p-0">
          <Link to="/transport/trains/$date/$number" params={{ date: v.departureDate!, number: v.vehicleNumber }} className={buttonVariants({ size: 'sm', className: 'border border-r-border' })}>
            Timetable
          </Link>
          <Link to="/agent" search={{ path: detailPath }} className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
            Agent view
          </Link>
        </CardFooter>
      )}
        </>
      )}
    </DetailsPanel>
  )
}

function StationPanel({ code, name, onClose }: { code: string; name?: string; onClose: () => void }) {
  const board = useQuery(queries.board(code))
  return (
    <DetailsPanel label={`Station ${name ?? code}`} className="w-[300px]" onClose={onClose}>
      {(close) => (
        <>
      <CardHeader className="border-b border-border p-3">
        <p className="label">Station · {code}</p>
        <CardTitle className="font-pixel text-2xl leading-none">
          <h2>{(name ?? code).replace(/ asema$/, '')}</h2>
        </CardTitle>
        <CardAction>
          <Button size="icon-xs" variant="ghost" onClick={close} aria-label="Close station details">
            <X />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="p-3">
        <p className="label mb-1">Next departures</p>
        {board.isPending && <PixelLoader />}
        {board.isError && <p className="font-mono text-xs">{board.error.message}</p>}
        <ul className="font-mono text-xs">
          {board.data?.data.departures.slice(0, 5).map((d) => (
            <li key={d.trainId + d.scheduledAt} className="flex justify-between gap-2 border-b border-border-subtle py-1">
              <span>{formatTime(d.estimatedAt ?? d.scheduledAt)}</span>
              <span className="w-14 truncate">{d.commuterLine ?? trainLabel(d.trainType, d.trainNumber)}</span>
              <span className="flex-1 truncate">{stationName(d.destination)}</span>
            </li>
          ))}
          {board.data && board.data.data.departures.length === 0 && <li className="py-1">No upcoming departures.</li>}
        </ul>
      </CardContent>
      <CardFooter className="border-border bg-transparent p-0">
        <Link to="/stations/$code" params={{ code }} className={buttonVariants({ size: 'sm', className: 'w-full border' })}>
          Full departure board
        </Link>
      </CardFooter>
        </>
      )}
    </DetailsPanel>
  )
}
