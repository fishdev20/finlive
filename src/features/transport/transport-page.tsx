/**
 * Unified live explorer: /transport and the mode presets /transport/{buses,
 * trams,metro,ferries}. Filters live in the URL (shareable, and the same
 * query the agent representation of this URL answers); filtering happens on
 * the server through /api/vehicles. Selection, follow and pause are UI state.
 *
 * /transport/trains is the Phase 1 rail explorer and is unchanged.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useSearch } from '@tanstack/react-router'
import { AnimatePresence } from 'motion/react'
import { Crosshair, PanelLeftClose, PanelLeftOpen, Pause, Play, RefreshCw, TriangleAlert, X } from 'lucide-react'
import { inBBox, type BBox, type ServiceAlert, type TransitVehicle, type TransportMode, type VehiclesQueryInput } from '@shared/domain'
import { queries } from '@/lib/api'
import { MODE_PLURAL, OCCUPANCY_LABEL, PROVIDER_LABEL, compass, formatAge, formatClock, formatDelay, formatSpeed, modeLabel, stopName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useNow } from '@/lib/use-now'
import { Button, buttonVariants } from '@/components/ui/button'
import { CardAction, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ErrorState, FreshnessIndicator, StatusBadge } from '@/components/status'
import { VehicleCardsSkeleton, VehicleDetailsSkeleton } from '@/components/skeletons'
import { DetailsPanel, ListPanel } from '@/features/map/explorer-panel'
import { useListDrawer } from '@/features/map/use-list-drawer'
import { TransitMap } from '@/features/map/transit-map'
import { RouteKey } from '@/features/map/route-key'
import { IdentityBadge, ModeGlyph, Warnings } from './common'
import { isHslId, useDerivedHeadings } from './derived-heading'
import { SeverityIcon } from './disruptions-page'
import { useAlertOverlay, useStopsInView } from './use-map-overlays'
import { ROUTE_NOTE, useVehicleRoute, type VehicleRoute } from './use-vehicle-route'

/** URL search parameters of the explorer (validated by the router, see router.tsx). */
interface TransportSearch {
  mode?: string
  provider?: string
  route?: string
  search?: string
  minDelay?: number
  lat?: number
  lon?: number
  radius?: number
  selected?: string
}

const PRESETS: Record<string, TransportMode> = { buses: 'bus', trams: 'tram', metro: 'metro', ferries: 'ferry' }
const MODES: TransportMode[] = ['train', 'metro', 'tram', 'bus', 'ferry']
/** The explorer shows every matching vehicle on the map, not a page of them. */
const MAP_LIMIT = 2000

export function TransportPage() {
  const { pathname } = useLocation()
  const preset = PRESETS[pathname.split('/')[2] ?? ''] ?? null
  const search = useSearch({ strict: false }) as TransportSearch
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const fullscreenRef = useRef<HTMLDivElement>(null)

  const [live, setLive] = useState(true)
  const [follow, setFollow] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  /** Small screens only: filters other than the search start collapsed so the list has room. */
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [inViewOnly, setInViewOnly] = useState(false)
  const [viewport, setViewport] = useState<BBox | null>(null)
  const [zoom, setZoom] = useState(0)
  const [showStops, setShowStops] = useState(true)
  /** The service alert whose routes are drawn on the map. */
  const [alertId, setAlertId] = useState<string | null>(null)
  const [text, setText] = useState(search.search ?? '')

  const setSearch = (patch: Partial<TransportSearch>) =>
    void navigate({
      to: pathname,
      search: (prev: TransportSearch) => Object.fromEntries(Object.entries({ ...prev, ...patch }).filter(([, v]) => v !== undefined && v !== '')),
      replace: true,
    } as never)

  // Debounce free-text search into the URL.
  useEffect(() => {
    const t = setTimeout(() => {
      if ((search.search ?? '') !== text.trim()) setSearch({ search: text.trim() || undefined })
    }, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  const modes = preset ? [preset] : (search.mode?.split(',').filter((m): m is TransportMode => MODES.includes(m as TransportMode)) ?? [])
  const query: VehiclesQueryInput = {
    mode: modes.length ? modes.join(',') : undefined,
    provider: search.provider,
    route: search.route,
    search: search.search,
    minDelay: search.minDelay,
    lat: search.lat,
    lon: search.lon,
    radius: search.lat !== undefined ? search.radius : undefined,
    limit: MAP_LIMIT,
  }
  const vehiclesQuery = useQuery(queries.vehicles(query, live))
  const doc = vehiclesQuery.data
  const vehicles = doc?.data
  const derived = useDerivedHeadings(vehicles)

  const selectedId = search.selected ?? null
  const select = (id: string | null) => {
    if (id === null) setFollow(false)
    setSearch({ selected: id ?? undefined })
  }
  const found = vehicles?.find((v) => v.id === selectedId) ?? null
  const [lastSelected, setLastSelected] = useState<TransitVehicle | null>(null)
  if (found && found !== lastSelected) setLastSelected(found)
  const selected = found ?? (lastSelected?.id === selectedId ? lastSelected : null)

  /** A link named a vehicle, and the first list has not arrived yet. */
  const selectionLoading = selectedId !== null && !selected && vehiclesQuery.isPending

  const { lines, basis } = useVehicleRoute(selected)

  const alertsQuery = useQuery({ ...queries.disruptions({ mode: modes.length ? modes.join(',') : undefined }), refetchInterval: live ? 60_000 : false })
  const alerts = alertsQuery.data?.data
  const selectedAlert = alerts?.find((a) => a.id === alertId) ?? null
  const overlay = useAlertOverlay(alerts, selectedAlert)
  const inView = useStopsInView({ enabled: showStops, viewport, zoom, modes })
  const openStop = (id: string) => void navigate({ to: '/stops/$id', params: { id } })

  const listed = useMemo(() => {
    const withPos = vehicles ?? []
    if (!inViewOnly || !viewport) return withPos
    return withPos.filter((v) => v.latitude !== null && v.longitude !== null && inBBox(v.longitude, v.latitude, viewport))
  }, [vehicles, inViewOnly, viewport])

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['vehicles'] })
  const title = preset ? `Live ${MODE_PLURAL[preset].toLowerCase()}` : 'Live transport'
  const activeFilters = Boolean((!preset && search.mode) || search.provider || search.route || search.search || search.minDelay !== undefined || search.lat !== undefined)
  const unpositioned = vehicles ? vehicles.filter((v) => v.latitude === null).length : 0

  const { list, style } = useListDrawer(sidebarOpen, setSidebarOpen, Boolean(selected) || selectionLoading)

  return (
    <div ref={fullscreenRef} style={style} className="relative isolate flex h-[calc(100svh-3rem-1px)] shrink-0 overflow-hidden bg-background">
      <ListPanel
        id="transport-sidebar"
        label="Filters and vehicle list"
        title={title}
        className="w-[360px]"
        open={sidebarOpen}
        list={list}
        status={
          doc ? (
            <>
              <span className="text-foreground tabular-nums" data-testid="vehicle-count">
                {doc.summary.matched}
              </span>{' '}
              vehicles · delay known for {doc.summary.delayKnown}
            </>
          ) : (
            ' '
          )
        }
        actions={
          <>
            <Button size="icon-sm" variant="outline" onClick={refresh} aria-label="Refresh now" title="Refresh now">
              <RefreshCw className={cn(vehiclesQuery.isFetching && 'motion-safe:animate-spin')} />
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
        <FreshnessIndicator freshness={doc?.freshness} error={vehiclesQuery.isError} paused={!live} className="border-b border-border px-3 py-2" />
        <Warnings warnings={doc?.warnings} className="rounded-none border-x-0 border-t-0 max-md:hidden" />
        {Boolean(doc?.warnings?.length) && (
          <details className="border-b border-border md:hidden">
            <summary className="flex min-h-9 cursor-pointer items-center justify-between px-3 font-mono text-xs uppercase tracking-wider">
              Partial data <span className="text-meta text-muted-foreground">details</span>
            </summary>
            <Warnings warnings={doc?.warnings} className="rounded-none border-x-0 border-b-0" />
          </details>
        )}

        <div className="flex flex-col gap-3 border-b border-border px-3 py-3">
          <div className="grid gap-1">
            <Label htmlFor="vehicle-search" className="text-caption text-muted-foreground uppercase max-md:sr-only">
              Search
            </Label>
            <div className="flex gap-2">
              <Input id="vehicle-search" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Line, stop or train number" className="h-9 flex-1 pointer-coarse:h-10" />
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
            {!preset && (
              <fieldset>
                <legend className="label">Mode</legend>
                <ToggleGroup
                  multiple
                  variant="outline"
                  size="sm"
                  spacing={1}
                  className="mt-1 flex-wrap"
                  aria-label="Mode"
                  value={modes}
                  onValueChange={(v) => setSearch({ mode: v.length ? v.join(',') : undefined })}
                >
                  {MODES.map((m) => {
                    const n = doc?.summary.byMode.find((x) => x.mode === m)?.count
                    return (
                      <ToggleGroupItem key={m} value={m} className="gap-1.5 normal-case tracking-normal">
                        <ModeGlyph mode={m} /> {modeLabel(m)}
                        {n !== undefined && !search.mode && <span className="text-muted-foreground group-aria-pressed/toggle:text-background/70">{n}</span>}
                      </ToggleGroupItem>
                    )
                  })}
                </ToggleGroup>
              </fieldset>
            )}
            <div className="grid grid-cols-2 gap-2">
              <fieldset>
                <legend className="label">Provider</legend>
                <ToggleGroup
                  size="sm"
                  spacing={0}
                  className="mt-1 grid w-full grid-cols-3 border border-border"
                  aria-label="Provider"
                  value={[search.provider ?? 'all']}
                  onValueChange={([p]) => setSearch({ provider: !p || p === 'all' ? undefined : p })}
                >
                  {(['all', 'digitraffic', 'hsl'] as const).map((p) => (
                    <ToggleGroupItem key={p} value={p} className="border-border px-1 text-meta not-last:border-r">
                      {p === 'all' ? 'All' : p === 'digitraffic' ? 'Rail' : 'HSL'}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </fieldset>
              <div className="grid gap-1">
                <Label htmlFor="route-filter" className="text-caption text-muted-foreground uppercase">
                  Route
                </Label>
                <Input
                  id="route-filter"
                  defaultValue={search.route ?? ''}
                  onBlur={(e) => setSearch({ route: e.target.value.trim() || undefined })}
                  onKeyDown={(e) => e.key === 'Enter' && setSearch({ route: e.currentTarget.value.trim() || undefined })}
                  placeholder="550, M1, R"
                  className="h-8"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Label className="text-meta pointer-coarse:min-h-9">
                <Checkbox checked={search.minDelay !== undefined} onCheckedChange={(c) => setSearch({ minDelay: c ? 180 : undefined })} />
                Delayed ≥ 3 min
              </Label>
              <Label className="text-meta pointer-coarse:min-h-9">
                <Checkbox checked={inViewOnly} onCheckedChange={(c) => setInViewOnly(Boolean(c))} />
                List: in view only
              </Label>
              <Label className="text-meta pointer-coarse:min-h-9">
                <Checkbox checked={showStops} onCheckedChange={(c) => setShowStops(Boolean(c))} />
                Stops on map
              </Label>
              {activeFilters && (
                <Button
                  variant="link"
                  size="xs"
                  onClick={() => {
                    setText('')
                    void navigate({ to: pathname, search: {}, replace: true } as never)
                  }}
                >
                  Reset
                </Button>
              )}
            </div>
            {inView.note && (
              <p className="font-mono text-meta text-muted-foreground" data-testid="stops-note">
                Stops: {inView.note}
              </p>
            )}
            {search.minDelay !== undefined && (
              <p className="font-mono text-meta text-muted-foreground">HSL realtime feeds carry no delay, so only railway trains can match.</p>
            )}
            {search.lat !== undefined && (
              <p className="font-mono text-meta text-muted-foreground">
                Within {search.radius ?? 1000} m of {search.lat.toFixed(4)}, {search.lon?.toFixed(4)}, nearest first.
              </p>
            )}
          </div>
        </div>

        <AlertPicker
          alerts={alerts}
          failed={alertsQuery.isError && !alerts}
          selectedId={selectedAlert?.id ?? null}
          hiddenRoutes={overlay.hiddenRoutes}
          onSelect={(id) => {
            // Following a vehicle would pull the map straight back.
            setFollow(false)
            setAlertId(id)
          }}
        />

        <ScrollArea className="min-h-0 flex-1">
          {vehiclesQuery.isPending && <VehicleCardsSkeleton />}
          {vehiclesQuery.isError && !doc && <ErrorState error={vehiclesQuery.error} onRetry={() => void vehiclesQuery.refetch()} className="m-3" />}
          {vehicles && listed.length === 0 && <p className="p-3 font-mono text-xs">No vehicles match{inViewOnly ? ' in this view' : ''}.</p>}
          <ul aria-label="Vehicles">
            {listed.slice(0, 300).map((v) => (
              <li key={v.id}>
                <Button
                  variant="ghost"
                  onClick={() => select(v.id === selectedId ? null : v.id)}
                  aria-pressed={v.id === selectedId}
                  className={cn(
                    'grid h-auto w-full grid-cols-[auto_5.5rem_1fr_auto] justify-stretch gap-2 border-x-0 border-t-0 border-b-border-subtle px-3 py-1.5 text-left font-mono font-normal normal-case tracking-normal pointer-coarse:min-h-11',
                    v.id === selectedId && 'bg-primary text-primary-foreground hover:bg-primary aria-pressed:bg-primary',
                  )}
                >
                  <ModeGlyph mode={v.mode} status={v.status} className={cn(v.id === selectedId && 'border-current')} />
                  <span className="truncate font-medium">{v.label}</span>
                  <span className="truncate opacity-70">{v.destination ? `→ ${stopName(v.destination)}` : v.latitude === null ? 'no position' : ''}</span>
                  <span className={cn('tabular-nums', v.status === 'delayed' && v.id !== selectedId && 'text-status-delayed')}>
                    {v.delaySeconds === null ? '—' : formatDelay(v.delaySeconds)}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
          {listed.length > 300 && (
            <p className="p-3 font-mono text-meta text-muted-foreground">
              Listing 300 of {listed.length}. All are on the map; narrow the filters or tick “in view only”.
            </p>
          )}
          {unpositioned > 0 && <p className="px-3 pb-3 font-mono text-meta text-muted-foreground">{unpositioned} listed without a valid position (not on the map).</p>}
        </ScrollArea>
      </ListPanel>

      <section aria-label="Map" className="relative min-h-0 flex-1 max-md:mb-(--drawer-space)">
        <TransitMap
          className="absolute inset-0"
          vehicles={vehicles}
          derivedHeadings={derived}
          selectedId={selectedId}
          onSelectVehicle={select}
          follow={follow}
          lines={lines}
          linesInferred={basis === 'track' || basis === 'approximate'}
          stops={inView.stops}
          alertStops={overlay.stops}
          alertLines={overlay.lines}
          fitTo={overlay.fitTo}
          onSelectStop={openStop}
          onViewportChange={(b, z) => {
            setViewport(b)
            setZoom(z)
          }}
          fullscreenContainer={fullscreenRef}
          initialCenter={preset || search.provider === 'hsl' ? [24.94, 60.19] : undefined}
          initialZoom={preset || search.provider === 'hsl' ? 10 : undefined}
        />
        <Button
          size="icon-sm"
          variant="outline"
          className="absolute top-2 left-2 z-10 bg-popover"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-controls="transport-sidebar"
          aria-expanded={sidebarOpen}
          aria-label={sidebarOpen ? 'Hide list' : 'Show list'}
        >
          {sidebarOpen ? <PanelLeftClose className="max-md:-rotate-90" /> : <PanelLeftOpen className="max-md:-rotate-90" />}
        </Button>
        {!sidebarOpen && doc && (
          <div className="absolute top-2 left-12 z-10 border pointer-coarse:left-14 border-border bg-popover px-2 py-1 font-mono text-meta">
            {doc.summary.matched} vehicles · <FreshnessIndicator freshness={doc.freshness} compact className="inline-flex" />
          </div>
        )}
        <Legend />
      </section>
      <AnimatePresence>
        {(selected || selectionLoading) && (
          <VehiclePanel
            key="vehicle"
            vehicle={selected}
            derivedHeading={(selected && derived.get(selected.id)) ?? null}
            follow={follow}
            onFollow={setFollow}
            onClose={() => select(null)}
            routeBasis={basis}
            alerts={alerts?.filter((a) => selected && ((selected.routeId !== null && a.routes.includes(selected.routeId)) || (selected.nextStop !== null && a.stops.includes(selected.nextStop.id)))) ?? []}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

/** Active service alerts. Choosing one draws its routes; the stops they name are always marked. */
function AlertPicker({ alerts, failed, selectedId, hiddenRoutes, onSelect }: { alerts: ServiceAlert[] | undefined; failed: boolean; selectedId: string | null; hiddenRoutes: number; onSelect: (id: string | null) => void }) {
  const [open, setOpen] = useState(false)
  if (failed) return <p className="border-b border-border px-3 py-2 font-mono text-meta text-muted-foreground">Service alerts are unavailable.</p>
  if (!alerts?.length) return null
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="shrink-0 border-b border-border">
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="w-full justify-between border-0 px-3 aria-expanded:bg-transparent pointer-coarse:h-10" />}>
        <span>
          Service alerts <span className="tabular-nums">{alerts.length}</span>
        </span>
        <span aria-hidden>{open ? '−' : '+'}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul aria-label="Service alerts" className="max-h-44 overflow-y-auto border-t border-border-subtle">
          {alerts.map((a) => (
            <li key={a.id}>
              <Button
                variant="ghost"
                aria-pressed={a.id === selectedId}
                onClick={() => onSelect(a.id === selectedId ? null : a.id)}
                className="h-auto w-full items-start justify-start gap-2 border-x-0 border-t-0 border-b-border-subtle px-3 py-1.5 text-left font-mono font-normal tracking-normal whitespace-normal normal-case aria-pressed:bg-muted pointer-coarse:min-h-11"
              >
                <SeverityIcon severity={a.severity} className="mt-0.5" />
                <span className="line-clamp-2">{a.header ?? 'Service alert'}</span>
              </Button>
            </li>
          ))}
        </ul>
        <p className="px-3 py-1.5 font-mono text-meta text-muted-foreground">
          {selectedId && hiddenRoutes > 0 ? `Too many routes to draw them all: ${hiddenRoutes} are left out. ` : 'Choose an alert to see its routes. '}
          <Link to="/disruptions" className="underline underline-offset-2">
            Full texts
          </Link>
        </p>
      </CollapsibleContent>
    </Collapsible>
  )
}

function Legend() {
  const [open, setOpen] = useState(() => typeof window === 'undefined' || window.matchMedia('(min-width: 768px)').matches)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="absolute bottom-2 left-2 z-10 border border-border bg-popover text-popover-foreground font-mono text-meta">
      <CollapsibleTrigger render={<Button variant="ghost" size="xs" className="w-full justify-between gap-4 aria-expanded:bg-transparent" />}>
        Legend <span aria-hidden>{open ? '−' : '+'}</span>
      </CollapsibleTrigger>
      <CollapsibleContent render={<ul className="space-y-1 border-t border-border px-2 py-1.5" />}>
        <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {[...MODES, null].map((m) => (
            <span key={m ?? 'unknown'} className="inline-flex items-center gap-1">
              <ModeGlyph mode={m} /> {m ? modeLabel(m) : '?'}
            </span>
          ))}
        </li>
        <li className="flex items-center gap-2">
          <ModeGlyph mode="train" status="on_time" /> On time
        </li>
        <li className="flex items-center gap-2">
          <ModeGlyph mode="train" status="delayed" /> Delayed <span className="text-muted-foreground">≥ 3 min</span>
        </li>
        <li className="flex items-center gap-2">
          <ModeGlyph mode="bus" status="unknown" /> Delay unknown <span className="text-muted-foreground">(all HSL)</span>
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block size-0 border-x-[4px] border-b-[7px] border-x-transparent border-b-foreground" /> Heading (provider)
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="relative inline-block size-0 border-x-[4px] border-b-[7px] border-x-transparent border-b-foreground after:absolute after:top-[2px] after:-left-[2px] after:border-x-[2px] after:border-b-[4px] after:border-x-transparent after:border-b-popover" />{' '}
          Heading (derived from movement)
        </li>
        <li className="flex items-center gap-2">
          <RouteKey /> Route of selected vehicle
        </li>
        <li className="flex items-center gap-2">
          <RouteKey dashed /> Route inferred along the track
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block size-2 rounded-full border border-foreground bg-background" /> Stop <span className="text-muted-foreground">(zoomed in)</span>
        </li>
        <li className="flex items-center gap-2">
          <TriangleAlert aria-hidden className="size-3 text-status-delayed" /> Stop with a service alert
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-[3px] w-4 bg-status-delayed" /> Routes of the chosen alert
        </li>
      </CollapsibleContent>
    </Collapsible>
  )
}

function VehiclePanel({
  vehicle: v,
  derivedHeading,
  follow,
  onFollow,
  onClose,
  routeBasis,
  alerts,
}: {
  /** Null while the first list loads: the panel is open with placeholders, and fills in place. */
  vehicle: TransitVehicle | null
  derivedHeading: number | null
  follow: boolean
  onFollow: (f: boolean) => void
  onClose: () => void
  routeBasis: VehicleRoute['basis']
  alerts: ServiceAlert[]
}) {
  const now = useNow(1000)
  const path = v && `/transport/vehicles/${encodeURIComponent(v.id)}`
  const heading = v?.headingDegrees ?? derivedHeading
  return (
    <DetailsPanel label={v?.label ?? 'Vehicle details'} testId="vehicle-panel" className="w-[310px]" onClose={onClose}>
      {(close) => !v || !path ? <VehicleDetailsSkeleton onClose={close} /> : (
        <>
        <CardHeader className="border-b border-border p-3">
          <p className="label">
            {modeLabel(v.mode)} · {v.providers.map((p) => PROVIDER_LABEL[p.provider]).join(' + ')}
            {v.operator ? ` · op. ${v.operator.toUpperCase()}` : ''}
          </p>
          <CardTitle className="font-pixel text-3xl leading-none">
            <h2>{v.label}</h2>
          </CardTitle>
          {(v.origin || v.destination) && (
            <p className="font-mono text-xs">
              {stopName(v.origin)} → {stopName(v.destination)}
            </p>
          )}
          <CardAction className="flex gap-1">
            <Toggle
              variant="outline"
              size="sm"
              className="size-7"
              pressed={follow}
              onPressedChange={onFollow}
              aria-label={follow ? 'Stop following' : 'Follow on map'}
              title={follow ? 'Stop following' : 'Follow'}
              disabled={v.latitude === null}
            >
              <Crosshair />
            </Toggle>
            <Button size="icon-xs" variant="ghost" onClick={close} aria-label="Close vehicle details">
              <X />
            </Button>
          </CardAction>
        </CardHeader>
        <dl className="grid grid-cols-2 border-b border-border font-mono text-xs [&>div]:border-border [&>div]:p-2.5 [&>div:nth-child(odd)]:border-r [&>div:nth-child(-n+4)]:border-b">
          <div>
            <dt className="label">Speed</dt>
            <dd className="font-pixel text-2xl">
              {formatSpeed(v.speedKmh)}
              <span className="ml-1 font-mono text-meta">km/h</span>
            </dd>
          </div>
          <div>
            <dt className="label">Delay</dt>
            <dd className={cn('font-pixel text-2xl', v.status === 'delayed' && 'text-status-delayed')} title={v.delaySeconds === null ? 'The provider sends no delay for this vehicle' : undefined}>
              {v.delaySeconds === null ? '—' : formatDelay(v.delaySeconds)}
            </dd>
          </div>
          <div>
            <dt className="label">Status</dt>
            <dd className="mt-1">
              <StatusBadge status={v.status} />
            </dd>
          </div>
          <div>
            <dt className="label">Heading</dt>
            <dd className="mt-1">
              {compass(heading)}
              {v.headingDegrees === null && derivedHeading !== null && <span className="text-muted-foreground"> (derived)</span>}
            </dd>
          </div>
          <div>
            <dt className="label">Next stop</dt>
            <dd className="mt-1 truncate">{stopName(v.nextStop)}</dd>
          </div>
          <div>
            <dt className="label">Occupancy</dt>
            <dd className="mt-1 truncate">{v.occupancy ? OCCUPANCY_LABEL[v.occupancy] : '—'}</dd>
          </div>
        </dl>
        <CardContent className="space-y-1.5 p-3 font-mono text-xs">
          <p className="flex items-center gap-2">
            <IdentityBadge identity={v.identity} />
            {v.routeName && <span>Route {v.routeName}</span>}
          </p>
          {v.identityNote && <p className="text-muted-foreground">{v.identityNote}</p>}
          <p className="text-muted-foreground">
            {v.latitude !== null && v.longitude !== null ? `${v.latitude.toFixed(4)}°N ${v.longitude.toFixed(4)}°E` : 'No valid position'}
          </p>
          <p className="text-muted-foreground">
            Observed {formatClock(v.observedAt)} ({formatAge(v.observedAt, now)}){v.stale && <span className="text-health-stale"> · stale position</span>}
          </p>
          {routeBasis && <p className="text-muted-foreground">{ROUTE_NOTE[routeBasis]}</p>}
          {alerts.length > 0 && (
            <ul aria-label="Alerts for this route" className="space-y-1 border-t border-border-subtle pt-1.5">
              {alerts.slice(0, 3).map((a) => (
                <li key={a.id} className="flex gap-2">
                  <SeverityIcon severity={a.severity} className="mt-0.5" />
                  <Link to="/disruptions" className="line-clamp-2 underline underline-offset-2">
                    {a.header ?? 'Service alert'}
                  </Link>
                </li>
              ))}
              {alerts.length > 3 && <li className="text-muted-foreground">+{alerts.length - 3} more</li>}
            </ul>
          )}
        </CardContent>
        <CardFooter className="grid grid-cols-3 border-border bg-transparent p-0">
          <Link to="/transport/vehicles/$id" params={{ id: v.id }} className={buttonVariants({ size: 'sm', className: 'border border-r-border' })}>
            Details
          </Link>
          {v.rail ? (
            <Link
              to="/transport/trains/$date/$number"
              params={{ date: v.rail.departureDate, number: String(v.rail.trainNumber) }}
              className={buttonVariants({ size: 'sm', variant: 'ghost', className: 'border-r border-border' })}
            >
              Timetable
            </Link>
          ) : v.routeId && isHslId(v.routeId) ? (
            <Link to="/routes/$id" params={{ id: v.routeId }} className={buttonVariants({ size: 'sm', variant: 'ghost', className: 'border-r border-border' })}>
              Route
            </Link>
          ) : (
            <span className="border-r border-border" />
          )}
          <Link to="/agent" search={{ path }} className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
            Agent view
          </Link>
        </CardFooter>
        </>
      )}
    </DetailsPanel>
  )
}
