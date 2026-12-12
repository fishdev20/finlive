/**
 * Development-only showcase of the design system (/design-system). Everything
 * here is the component the application uses, never a copy, so a change to a
 * component shows up on this page. Hover and focus states: use the controls.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowRight, Bus, Check, Copy, Crosshair, Map as MapIcon, Pause, RefreshCw, Search, TrainFront, TriangleAlert, X } from 'lucide-react'
import type { Freshness, IdentityResolution, OperationalStatus } from '@shared/domain'
import { STATUS_LABEL, modeLabel } from '@/lib/format'
import { useTheme } from '@/lib/theme'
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
import { IdentityBadge, ModeGlyph, Warnings } from '@/features/transport/common'

const COLORS: Array<[string, string[]]> = [
  ['Surfaces', ['background', 'card', 'popover', 'muted', 'accent', 'secondary']],
  ['Content', ['foreground', 'muted-foreground', 'border', 'border-subtle', 'input', 'ring']],
  ['Brand and selection', ['primary', 'primary-foreground', 'inverse', 'inverse-foreground', 'hard-shadow']],
  ['Function', ['destructive', 'warning', 'success', 'info']],
  ['Service status', ['status-on-time', 'status-delayed', 'status-cancelled', 'status-unknown']],
  ['Provider health', ['health-ok', 'health-stale', 'health-error']],
  ['Charts', ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5']],
  ['Sidebar', ['sidebar', 'sidebar-foreground', 'sidebar-primary', 'sidebar-accent', 'sidebar-border', 'sidebar-ring']],
  ['Map', ['map-land', 'map-area', 'map-water', 'map-road', 'map-building', 'map-line', 'map-label']],
]
const VARIANTS = ['signal', 'default', 'outline', 'inverse', 'secondary', 'ghost', 'destructive', 'link'] as const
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

function Section({ index, title, children }: { index: string; title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4">
      <SectionLabel index={index}>{title}</SectionLabel>
      {children}
    </section>
  )
}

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

      <div className="grid gap-12 p-4 sm:p-8">
        <Section index="01" title="Color">
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {COLORS.map(([group, names]) => (
              <div key={group}>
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

        <Section index="02" title="Typography">
          <p className="font-pixel text-display uppercase">Geist Pixel</p>
          <p className="font-pixel text-3xl">Pixel 30: page and panel titles, large figures</p>
          <p className="max-w-prose text-base">Geist Sans 16: running text. Trains, trams and ferries across Finland, with ä, ö and å.</p>
          <p className="text-sm">Geist Sans 14: secondary text and descriptions.</p>
          <p className="font-mono text-xs tabular-nums">Geist Mono 12: controls, tables and times 12:34 +5 min</p>
          <p className="font-mono text-meta text-muted-foreground">Geist Mono 11 (meta): hints, units and notes</p>
          <p className="label">Label: section and field names</p>
        </Section>

        <Section index="03" title="Spacing, borders and shadow">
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

        <Section index="04" title="Icons">
          <Row>
            {Object.entries(ICONS).map(([name, Icon]) => (
              <span key={name} className="grid justify-items-center gap-1 font-mono text-meta text-muted-foreground">
                <Icon aria-hidden className="size-4 text-foreground" /> {name}
              </span>
            ))}
          </Row>
        </Section>

        <Section index="05" title="Buttons">
          {(['lg', 'default', 'sm'] as const).map((s) => (
            <Row key={s}>
              {(['default', 'outline', 'inverse'] as const).flatMap((v) =>
                [true, false].map((raised) => (
                  <Button key={`${v}-${raised}`} variant={v} size={s} raised={raised}>
                    View trains
                  </Button>
                )),
              )}
            </Row>
          ))}
          {VARIANTS.map((v) => (
            <Row key={v}>
              <span className="label w-24">{v}</span>
              <Button variant={v}>Button</Button>
              <Button variant={v} disabled>
                Disabled
              </Button>
              <Button variant={v} disabled aria-busy>
                <Spinner aria-hidden role={undefined} aria-label={undefined} className="size-3 gap-px" /> Loading
              </Button>
              {(v === 'outline' || v === 'ghost') && (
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

        <Section index="06" title="Forms">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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

        <Section index="07" title="Cards and scroll area">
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

        <Section index="08" title="Data table">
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

        <Section index="09" title="Navigation">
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

        <Section index="10" title="Overlays and disclosure">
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

        <Section index="11" title="Status, loading and errors">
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

        <Section index="12" title="Charts">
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

        <Section index="13" title="Map markers">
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

        <Section index="14" title="Dithered illustration">
          <DitherRail className="aspect-[16/10] max-w-xl" />
        </Section>
      </div>
    </>
  )
}
