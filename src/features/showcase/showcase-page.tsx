/**
 * Development-only showcase of the design system (/design-system). Everything
 * here is the component the application uses, never a copy, so a change to a
 * component shows up on this page. Hover and focus states: use the controls.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowRight, Bus, Check, ChevronLeft, Copy, Crosshair, Download, Map as MapIcon, Pause, RefreshCw, Search, TrainFront, TriangleAlert, X } from 'lucide-react'
import type { Freshness, IdentityResolution, OperationalStatus } from '@shared/domain'
import { STATUS_LABEL, modeLabel } from '@/lib/format'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Progress, ProgressLabel, ProgressValue } from '@/components/ui/progress'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { DitherRail } from '@/components/dither-rail'
import { ErrorState, FreshnessIndicator, LiveDot, PixelLoader, SectionLabel, Stat, StatusBadge, StatusGlyph } from '@/components/status'
import { TimelineStop, type TimelineState, type TimelineTrack } from '@/components/timeline'
import { ThemeOptions } from '@/components/theme-selector'
import { readMapColors } from '@/features/map/map-style'
import { RouteKey } from '@/features/map/route-key'
import { SPRITE_MODES, marker, type SpriteMode } from '@/features/map/transit-sprites'
import { AlertList } from '@/features/transport/disruptions-page'
import { TableOfContents, type TocItem } from './table-of-contents'
import { IdentityBadge, ModeGlyph, Warnings } from '@/features/transport/common'
import {
  DepartureTableSkeleton,
  InspectorSkeleton,
  ListSkeleton,
  MapSkeleton,
  NetworkStatsSkeleton,
  RankListSkeleton,
  RouteCardsSkeleton,
  RoutePanelSkeleton,
  SkeletonLine,
  StopListSkeleton,
  TableSkeleton,
  VehicleCardsSkeleton,
  VehicleDetailsSkeleton,
} from '@/components/skeletons'
import {
  RoutePageSkeleton,
  StationPageSkeleton,
  StopPageSkeleton,
  TrainPageSkeleton,
  TrainsMapPageSkeleton,
  TransportPageSkeleton,
  VehiclePageSkeleton,
} from '@/components/page-skeletons'

const COLORS: Array<[string, string[]]> = [
  ['Surfaces', ['background', 'card', 'popover', 'muted', 'accent', 'secondary']],
  ['Content', ['foreground', 'muted-foreground', 'border', 'border-subtle', 'input', 'ring', 'skeleton', 'skeleton-mark']],
  ['Brand and selection', ['primary', 'primary-foreground', 'inverse', 'inverse-foreground', 'hard-shadow', 'raised', 'raised-foreground', 'raised-shadow']],
  ['Function', ['destructive', 'warning', 'success', 'info']],
  ['Service status', ['status-on-time', 'status-delayed', 'status-cancelled', 'status-unknown']],
  ['Provider health', ['health-ok', 'health-stale', 'health-error']],
  ['Charts', ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5']],
  ['Sidebar', ['sidebar', 'sidebar-foreground', 'sidebar-primary', 'sidebar-accent', 'sidebar-border', 'sidebar-ring']],
  ['Map', ['map-land', 'map-area', 'map-water', 'map-road', 'map-building', 'map-line', 'map-label']],
]
const SKELETONS = [
  ['default', 'Text and values. Fades slowly.'],
  ['scan', 'The main item of a view, once. A yellow line passes.'],
  ['hatch', 'Space for a map or picture, and unavailable content. Still.'],
  ['pixel', 'Large figures in Geist Pixel. Two-step flicker.'],
  ['static', 'Repeated rows. Still.'],
] as const
const VARIANTS = ['primary', 'secondary', 'default', 'outline', 'subtle', 'ghost', 'destructive', 'link'] as const
const STATUSES: OperationalStatus[] = ['on_time', 'delayed', 'cancelled', 'unknown']
const ICONS = { ArrowRight, Bus, Check, Copy, Crosshair, MapIcon, Pause, RefreshCw, Search, TrainFront, TriangleAlert, X }

const STOPS: Array<{ name: string; state: TimelineState; before?: TimelineTrack; after?: TimelineTrack }> = [
  { name: 'Passed', state: 'passed', after: 'passed' },
  { name: 'Passed, train has left', state: 'passed', before: 'passed', after: 'active' },
  { name: 'Next stop', state: 'current', before: 'active', after: 'ahead' },
  { name: 'Cancelled stop', state: 'cancelled', before: 'ahead', after: 'ahead' },
  { name: 'Ahead', state: 'ahead', before: 'ahead' },
]

const NOTICES = (['severe', 'warning', 'info', 'unknown', 'info'] as const).map((severity, i) => ({
  id: `notice-${i}`,
  provider: 'hsl' as const,
  severity,
  cause: null,
  effect: 'DETOUR',
  header: 'Example service notice',
  description: 'The band shows the severity with a colour, an icon and a word.',
  language: 'en',
  url: null,
  activeFrom: '2026-12-12T08:00:00Z',
  activeUntil: '2026-12-13T08:00:00Z',
  active: i < 4,
  routes: [],
  stops: [],
  modes: ['tram' as const],
}))

const freshness = (stale: boolean): Freshness => {
  const at = new Date().toISOString()
  return { fetchedAt: at, observedAt: at, ageSeconds: 0, stale, sources: [] }
}

/** In page order: the table of contents, the numbers and the links all come from here. */
const SECTIONS = [
  'Color',
  'Typography',
  'Spacing, borders and shadow',
  'Icons',
  'Buttons',
  'Forms',
  'Cards and scroll area',
  'Data table',
  'Navigation',
  'Overlays and disclosure',
  'Status, loading and errors',
  'Charts',
  'Map markers',
  'Dithered illustration',
  'Loading skeletons',
] as const
type SectionTitle = (typeof SECTIONS)[number]
const number = (title: SectionTitle) => String(SECTIONS.indexOf(title) + 1).padStart(2, '0')
const anchor = (title: string) => title.toLowerCase().replace(/[^a-z]+/g, '-')

function Section({ title, children }: { title: SectionTitle; children: ReactNode }) {
  return (
    <section id={anchor(title)} aria-label={title} className="scroll-mt-4 space-y-4">
      <SectionLabel index={number(title)}>{title}</SectionLabel>
      {children}
    </section>
  )
}

const EXAMPLES = [
  'Vehicle cards',
  'Vehicle details drawer',
  'Network statistics',
  'Departure table',
  'Journey timetable',
  'Route panel',
  'Route stops',
  'Route cards',
  'Agent Inspector: one response',
  'Agent Inspector: comparison',
  'Map, loading',
  'Map, basemap unavailable',
  'Ranked list',
  'Panel list and one line of text',
  'Whole pages',
] as const
const within = (section: SectionTitle, title: string) => `${anchor(section)}-${anchor(title)}`
const SUBSECTIONS: Partial<Record<SectionTitle, readonly string[]>> = {
  Color: COLORS.map(([group]) => group),
  'Loading skeletons': EXAMPLES,
}
const CONTENTS: TocItem[] = SECTIONS.map((title) => ({
  id: anchor(title),
  title,
  children: SUBSECTIONS[title]?.map((sub) => ({ id: within(title, sub), title: sub })),
}))

const PAGES = {
  'Live map': TransportPageSkeleton,
  Trains: TrainsMapPageSkeleton,
  Vehicle: VehiclePageSkeleton,
  Train: TrainPageSkeleton,
  Station: StationPageSkeleton,
  Stop: StopPageSkeleton,
  Route: RoutePageSkeleton,
}

/** The skeleton of a whole page, as the router shows it. */
function PagePreview() {
  const [page, setPage] = useState<keyof typeof PAGES>('Live map')
  const Preview = PAGES[page]
  return (
    <Example title="Whole pages" wide>
      <ToggleGroup variant="outline" spacing={1} aria-label="Page to preview" className="flex-wrap" value={[page]} onValueChange={([next]) => next && setPage(next as keyof typeof PAGES)}>
        {Object.keys(PAGES).map((name) => (
          <ToggleGroupItem key={name} value={name}>
            {name}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div data-testid="page-preview" className="mt-3 overflow-hidden border border-border">
        <Preview label={null} />
      </div>
    </Example>
  )
}

const Example = ({ title, wide, children }: { title: (typeof EXAMPLES)[number]; wide?: boolean; children: ReactNode }) => (
  <div id={within('Loading skeletons', title)} className={cn('scroll-mt-4', wide && 'lg:col-span-2')}>
    <h3 className="mb-2 font-mono text-xs">{title}</h3>
    {children}
  </div>
)

const Row = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center gap-3">{children}</div>

/** The sprite the map draws, from the same function. */
function Sprite({ mode, state }: { mode: SpriteMode; state: OperationalStatus | 'selected' }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const theme = useTheme()
  useEffect(() => {
    const image = marker(mode, state, readMapColors())
    const canvas = ref.current!
    canvas.width = image.width
    canvas.height = image.height
    canvas.getContext('2d')!.putImageData(image, 0, 0)
    canvas.style.width = `${image.width / 2}px`
  }, [mode, state, theme])
  return <canvas ref={ref} role="img" aria-label={`${mode}, ${state.replace('_', ' ')}`} className="inline-block" />
}

export function ShowcasePage() {
  const [pressed, setPressed] = useState(true)
  const [mode, setMode] = useState(['train'])
  const [now] = useState(() => ({ live: freshness(false), stale: freshness(true) }))

  return (
    <>
      <header className="grid gap-6 border-b border-border p-4 sm:p-8 md:grid-cols-[1fr_18rem] md:items-end">
        <div>
          <p className="label">Development only</p>
          <h1 className="mt-2 font-pixel text-5xl leading-none sm:text-6xl">Design system</h1>
          <p className="mt-4 max-w-2xl text-sm">Every component the application has, in its supported states. Rules and reasons are in DESIGN_SYSTEM.md.</p>
        </div>
        <ThemeOptions />
      </header>

      <div className="xl:grid xl:grid-cols-[17rem_minmax(0,1fr)]">
        {/* Above the sections; beside them, and always in view, on wide screens. */}
        <div className="p-4 pb-0 sm:px-8 xl:sticky xl:top-0 xl:self-start xl:py-8 xl:pr-0">
          <TableOfContents items={CONTENTS} />
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-12 p-4 sm:p-8">
          <Section title="Color">
            <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
              {COLORS.map(([group, names]) => (
                <div key={group} id={within('Color', group)} className="scroll-mt-4">
                  <h3 className="label mb-2">{group}</h3>
                  <ul className="border border-border font-mono text-xs">
                    {names.map((n) => (
                      <li key={n} className="flex items-center gap-3 not-last:border-b not-last:border-border-subtle">
                        <span aria-hidden className="h-8 w-16 border-r border-border" style={{ background: `var(--${n})` }} /> {n}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Typography">
            <p className="font-pixel text-display uppercase">Geist Pixel</p>
            <p className="font-pixel text-3xl">Pixel 30: page and panel titles, large figures</p>
            <p className="max-w-prose text-base">Geist Sans 16: running text. Trains, trams and ferries across Finland, with ä, ö and å.</p>
            <p className="text-sm">Geist Sans 14: secondary text and descriptions.</p>
            <p className="font-mono text-xs tabular-nums">Geist Mono 12: controls, tables and times 12:34 +5 min</p>
            <p className="font-mono text-meta text-muted-foreground">Geist Mono 11 (meta): hints, units and notes</p>
            <p className="label">Label: section and field names</p>
          </Section>

          <Section title="Spacing, borders and shadow">
            <Row>
              {[1, 2, 3, 4, 6, 8].map((n) => (
                <span key={n} className="flex items-center gap-2 font-mono text-meta">
                  <span aria-hidden className="h-4 bg-foreground" style={{ width: `calc(var(--spacing) * ${n})` } as CSSProperties} /> {n * 4}px
                </span>
              ))}
            </Row>
            <div className="grid gap-6 font-mono text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="border border-border p-4">border: frames</div>
              <div className="border border-border-subtle p-4">border-subtle: rows</div>
              <div className="border border-dashed border-border p-4">dashed: uncertain or inactive</div>
              <div className="border border-primary-foreground bg-primary p-4 text-primary-foreground shadow-hard">shadow-hard: main action only</div>
            </div>
          </Section>

          <Section title="Icons">
            <Row>
              {Object.entries(ICONS).map(([name, Icon]) => (
                <span key={name} className="grid justify-items-center gap-1 font-mono text-meta text-muted-foreground">
                  <Icon aria-hidden className="size-4 text-foreground" /> {name}
                </span>
              ))}
            </Row>
          </Section>

          <Section title="Buttons">
            <Row>
              <Button variant="primary" size="lg">
                Contact us
              </Button>
              <Button variant="secondary" size="lg">
                View docs
              </Button>
            </Row>
            <Row>
              <Button>Apply (3)</Button>
              <Button variant="outline">Clear</Button>
              <Button variant="subtle" size="icon" aria-label="Previous page">
                <ChevronLeft />
              </Button>
              <Button variant="subtle" size="icon" aria-label="Page 1" aria-current="page">
                1
              </Button>
            </Row>
            {VARIANTS.map((v) => (
              <Row key={v}>
                <span className="label w-24">{v}</span>
                <Button variant={v}>Button</Button>
                {v === 'link' && (
                  <>
                    <Button variant={v}>
                      Learn more <ArrowRight />
                    </Button>
                    <Button variant={v}>
                      <Download /> Download
                    </Button>
                  </>
                )}
                <Button variant={v} disabled>
                  Disabled
                </Button>
                <Button variant={v} disabled aria-busy>
                  <Spinner aria-hidden role={undefined} aria-label={undefined} className="size-3 gap-px" /> Loading
                </Button>
                {(v === 'outline' || v === 'subtle' || v === 'ghost') && (
                  <Button variant={v} aria-pressed>
                    Pressed
                  </Button>
                )}
              </Row>
            ))}
            <Row>
              <span className="label w-24">sizes</span>
              {(['xs', 'sm', 'default', 'lg'] as const).map((s) => (
                <Button key={s} size={s}>
                  {s}
                </Button>
              ))}
              {(['icon-xs', 'icon-sm', 'icon', 'icon-lg'] as const).map((s) => (
                <Button key={s} size={s} variant="outline" aria-label={`Refresh, ${s}`}>
                  <RefreshCw />
                </Button>
              ))}
            </Row>
          </Section>

          <Section title="Forms">
            {/* items-start: an error under one field must not push the others out of line. */}
            <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="grid gap-1">
                <Label htmlFor="ds-input">Input</Label>
                <Input id="ds-input" placeholder="Train no., station…" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ds-filled">Filled</Label>
                <Input id="ds-filled" defaultValue="IC 27" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ds-invalid">Invalid</Label>
                <Input id="ds-invalid" defaultValue="/nowhere" aria-invalid aria-describedby="ds-error" />
                <p id="ds-error" className="font-mono text-meta text-destructive">
                  Unknown path
                </p>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ds-disabled">Disabled</Label>
                <Input id="ds-disabled" disabled defaultValue="Not available" />
              </div>
            </div>
            <Row>
              <Label>
                <Checkbox /> Off
              </Label>
              <Label>
                <Checkbox defaultChecked /> On
              </Label>
              <Label>
                <Checkbox aria-invalid /> Invalid
              </Label>
              <Label>
                <Checkbox disabled defaultChecked /> Disabled
              </Label>
            </Row>
            <Row>
              <Toggle pressed={pressed} onPressedChange={setPressed}>
                Toggle
              </Toggle>
              <Toggle variant="outline" pressed={pressed} onPressedChange={setPressed} aria-label="Pause">
                <Pause />
              </Toggle>
              <Toggle variant="outline" disabled>
                Disabled
              </Toggle>
              <ToggleGroup variant="outline" spacing={1} aria-label="Mode" value={mode} onValueChange={setMode} multiple>
                {(['train', 'tram', 'bus'] as const).map((m) => (
                  <ToggleGroupItem key={m} value={m}>
                    <ModeGlyph mode={m} /> {modeLabel(m)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Row>
          </Section>

          <Section title="Cards and scroll area">
            <div className="grid gap-4 md:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle>IC 27</CardTitle>
                  <CardDescription>Helsinki → Rovaniemi</CardDescription>
                  <CardAction>
                    <Button size="icon-xs" variant="ghost" aria-label="Close example">
                      <X />
                    </Button>
                  </CardAction>
                </CardHeader>
                <CardContent>Flat, one thin border, no shadow.</CardContent>
                <CardFooter>Footer</CardFooter>
              </Card>
              <Card size="sm">
                <CardHeader>
                  <CardTitle>Small</CardTitle>
                </CardHeader>
                <CardContent>Tighter spacing for dense panels.</CardContent>
              </Card>
              <ScrollArea className="h-32 border border-border">
                <ul className="p-3 font-mono text-xs">
                  {Array.from({ length: 20 }, (_, i) => (
                    <li key={i}>Row {i + 1}</li>
                  ))}
                </ul>
              </ScrollArea>
            </div>
          </Section>

          <Section title="Data table">
            <Table>
              <TableCaption>The selected row has a yellow edge and a grey fill.</TableCaption>
              <TableHeader>
                <TableRow>
                  {['Train', 'Next stop', 'Delay', 'Status'].map((h) => (
                    <TableHead key={h} scope="col">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {STATUSES.map((s, i) => (
                  <TableRow key={s} data-state={i === 1 ? 'selected' : undefined}>
                    <TableCell>IC {20 + i}</TableCell>
                    <TableCell>Tampere</TableCell>
                    <TableCell className={s === 'delayed' ? 'text-status-delayed tabular-nums' : 'tabular-nums'}>{s === 'delayed' ? '+7 min' : s === 'on_time' ? '0' : '—'}</TableCell>
                    <TableCell>
                      <StatusBadge status={s} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={4}>4 trains</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
            <ol aria-label="Timeline" className="max-w-xs font-mono text-xs">
              {STOPS.map(({ name, ...stop }) => (
                <li key={name} className="relative border-b border-border-subtle py-2 pl-9">
                  <TimelineStop {...stop} /> {name}
                </li>
              ))}
            </ol>
          </Section>

          <Section title="Navigation">
            <p className="text-sm">The site header above is the real one: the current page is yellow.</p>
            {(['default', 'line'] as const).map((v) => (
              <Tabs key={v} defaultValue="preview">
                <TabsList variant={v} aria-label={`Tabs, ${v}`}>
                  <TabsTrigger value="preview">Preview</TabsTrigger>
                  <TabsTrigger value="raw">Raw</TabsTrigger>
                  <TabsTrigger value="off" disabled>
                    Disabled
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="preview">Preview panel ({v})</TabsContent>
                <TabsContent value="raw">Raw panel ({v})</TabsContent>
              </Tabs>
            ))}
          </Section>

          <Section title="Overlays and disclosure">
            <Row>
              <Popover>
                <PopoverTrigger render={<Button variant="outline" />}>Open popover</PopoverTrigger>
                <PopoverContent aria-label="Example popover" align="start" className="p-3 text-sm">
                  Square, bordered, flat.
                </PopoverContent>
              </Popover>
              <Drawer showSwipeHandle>
                <DrawerTrigger render={<Button variant="outline" />}>Open drawer</DrawerTrigger>
                <DrawerContent>
                  <DrawerHeader>
                    <DrawerTitle>Drawer</DrawerTitle>
                    <DrawerDescription>Modal here. On the map pages it is not modal.</DrawerDescription>
                  </DrawerHeader>
                  <DrawerFooter>
                    <DrawerClose render={<Button variant="outline" />}>Close</DrawerClose>
                  </DrawerFooter>
                </DrawerContent>
              </Drawer>
            </Row>
            <Collapsible defaultOpen className="w-64 border border-border">
              <CollapsibleTrigger render={<Button variant="ghost" className="w-full justify-between" />}>Collapsible</CollapsibleTrigger>
              <CollapsibleContent className="border-t border-border p-3 text-sm">Content</CollapsibleContent>
            </Collapsible>
          </Section>

          <Section title="Status, loading and errors">
            <Row>
              {STATUSES.map((s) => (
                <StatusBadge key={s} status={s} />
              ))}
            </Row>
            <Row>
              {(['default', 'secondary', 'destructive', 'outline', 'ghost', 'link'] as const).map((v) => (
                <Badge key={v} variant={v}>
                  {v}
                </Badge>
              ))}
              {(['single', 'merged', 'ambiguous', 'conflict'] satisfies IdentityResolution[]).map((i) => (
                <IdentityBadge key={i} identity={i} />
              ))}
            </Row>
            <Row>
              {(['live', 'stale', 'error', 'paused', 'loading'] as const).map((s) => (
                <span key={s} className="flex items-center gap-2 font-mono text-xs">
                  <LiveDot state={s} /> {s}
                </span>
              ))}
            </Row>
            <FreshnessIndicator freshness={now.live} />
            <FreshnessIndicator freshness={now.stale} />
            <FreshnessIndicator freshness={undefined} error />
            <PixelLoader label="Loading trains" />
            <div className="grid gap-4 md:grid-cols-2">
              <div className="col-span-full">
                <AlertList alerts={NOTICES} className="mt-0 lg:grid-cols-2" />
              </div>
              <Alert>
                <TriangleAlert />
                <AlertTitle>Alert</AlertTitle>
                <AlertDescription>Neutral information with an icon.</AlertDescription>
                <AlertAction>
                  <Button size="xs" variant="outline">
                    Action
                  </Button>
                </AlertAction>
              </Alert>
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertTitle>Destructive</AlertTitle>
                <AlertDescription>Something failed.</AlertDescription>
              </Alert>
              <Warnings warnings={['HSL trip updates are unavailable.']} />
              <ErrorState error={new Error('The provider did not answer.')} onRetry={() => {}} />
            </div>
            <div className="grid grid-cols-2 border border-border md:grid-cols-4 [&>*:not(:last-child)]:border-r">
              <Stat label="Trains" value={43} pixel />
              <Stat label="Delayed" value={2} pixel accent hint="≥ 3 min" />
              <Stat label="Next stop" value="Simpele" />
              <Stat label="Loading" value="" loading />
            </div>
          </Section>

          <Section title="Charts">
            <p className="text-sm">The application charts are labelled bars. The value is always printed, so color is never the only cue.</p>
            <div className="grid max-w-md gap-3">
              {[16, 5, 0].map((n) => (
                <Progress key={n} value={(n / 18) * 100} className="[&_[data-slot=progress-track]]:h-3">
                  <ProgressLabel>{n === 16 ? 'Trains' : n === 5 ? 'Trams' : 'Ferries'}</ProgressLabel>
                  <ProgressValue>{() => n}</ProgressValue>
                </Progress>
              ))}
            </div>
          </Section>

          <Section title="Map markers">
            <Table className="w-auto">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Mode</TableHead>
                  {[...STATUSES, 'selected' as const].map((s) => (
                    <TableHead key={s} scope="col">
                      {s === 'selected' ? 'Selected' : STATUS_LABEL[s]}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {SPRITE_MODES.map((m) => (
                  <TableRow key={m}>
                    <TableHead scope="row">{m}</TableHead>
                    {[...STATUSES, 'selected' as const].map((s) => (
                      <TableCell key={s}>
                        <Sprite mode={m} state={s} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Row>
              {STATUSES.map((s) => (
                <span key={s} className="flex items-center gap-2 font-mono text-xs">
                  <StatusGlyph status={s} /> {STATUS_LABEL[s]}
                </span>
              ))}
              <span className="flex items-center gap-2 font-mono text-xs">
                <StatusGlyph status="on_time" selected /> Selected
              </span>
              <span className="flex items-center gap-2 font-mono text-xs">
                <RouteKey /> Route
              </span>
              <span className="flex items-center gap-2 font-mono text-xs">
                <RouteKey dashed /> Route along track
              </span>
            </Row>
          </Section>

          <Section title="Dithered illustration">
            <DitherRail className="aspect-[16/10] max-w-xl" />
          </Section>

          <Section title="Loading skeletons">
            <p className="max-w-prose text-sm">Shown only while there is no data. A refresh keeps the data on screen. With reduced motion, every variant is still.</p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {SKELETONS.map(([variant, use]) => (
                <div key={variant} className="space-y-2">
                  <Skeleton variant={variant} className="h-20" />
                  <p className="font-mono text-xs">{variant}</p>
                  <p className="font-mono text-meta text-muted-foreground">{use}</p>
                </div>
              ))}
            </div>
            <div className="grid gap-8 lg:grid-cols-2">
              <Example title="Vehicle cards">
                <div className="border border-border">
                  <VehicleCardsSkeleton label={null} rows={6} />
                </div>
              </Example>
              <Example title="Vehicle details drawer">
                <Card className="w-[310px] max-w-full gap-0 py-0">
                  <VehicleDetailsSkeleton label={null} closeLabel="Close example" onClose={() => {}} />
                </Card>
              </Example>
              <Example title="Network statistics" wide>
                <div className="border border-border">
                  <NetworkStatsSkeleton label={null} />
                </div>
              </Example>
              <Example title="Departure table">
                <DepartureTableSkeleton label={null} rows={6} />
              </Example>
              <Example title="Journey timetable">
                <TableSkeleton className="mt-3" columns={['Stop', 'Actual or estimate']} rows={6} timeline />
              </Example>
              <Example title="Route panel">
                <div className="border border-border p-4">
                  <RoutePanelSkeleton label={null} />
                </div>
              </Example>
              <Example title="Route stops">
                <StopListSkeleton rows={8} />
              </Example>
              <Example title="Route cards" wide>
                <RouteCardsSkeleton label={null} rows={6} />
              </Example>
              <Example title="Agent Inspector: one response">
                <InspectorSkeleton label={null} />
              </Example>
              <Example title="Agent Inspector: comparison">
                <InspectorSkeleton label={null} compare />
              </Example>
              <Example title="Map, loading">
                <div className="relative h-64 overflow-hidden border border-border">
                  <MapSkeleton label={null} />
                </div>
              </Example>
              <Example title="Map, basemap unavailable">
                <div className="relative h-64 overflow-hidden border border-border">
                  <MapSkeleton failed />
                </div>
              </Example>
              <Example title="Ranked list">
                <RankListSkeleton />
              </Example>
              <Example title="Panel list and one line of text">
                <ListSkeleton label={null} />
                <SkeletonLine className="mt-3 text-sm" width="w-48" />
              </Example>
              <PagePreview />
            </div>
          </Section>
        </div>
      </div>
    </>
  )
}
