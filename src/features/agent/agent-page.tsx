import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Check, Copy, Play } from 'lucide-react'
import { queries } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ErrorState, SectionLabel } from '@/components/status'
import { InspectorSkeleton } from '@/components/skeletons'
import { REPRESENTATIONS, REP_KEYS, inspect, isAllowedPath, measureHumanPath, type HumanPathCost, type InspectResult, type Rep } from './inspector'
import { MarkdownPreview } from './markdown-preview'
import { JsonTree } from './json-tree'

export function AgentPage() {
  const search = useSearch({ from: '/agent' })
  const navigate = useNavigate({ from: '/agent' })
  const network = useQuery(queries.network())
  const sampleTrain = network.data?.data.fastest[0] ?? network.data?.data.mostDelayed[0]

  const presets = [
    { path: '/', label: 'Home' },
    { path: '/transport/trains', label: 'Live trains' },
    { path: '/transport/trains?trainType=IC&limit=10', label: 'Live trains · IC, 10' },
    ...(sampleTrain?.departureDate ? [{ path: `/transport/trains/${sampleTrain.departureDate}/${sampleTrain.vehicleNumber}`, label: `Train ${sampleTrain.trainType ?? ''} ${sampleTrain.vehicleNumber}` }] : []),
    { path: '/stations/HKI', label: 'Station · Helsinki' },
    { path: '/network', label: 'Network' },
    { path: '/transport?mode=tram&limit=20', label: 'All modes · trams, 20' },
    { path: '/transport/trams?route=9', label: 'Tram line 9' },
    { path: '/transport?lat=60.1719&lon=24.9414&radius=500', label: 'Within 500 m of Helsinki Central' },
    { path: `/routes/${encodeURIComponent('hsl:31M1')}`, label: 'Route · metro M1' },
    { path: `/stops/${encodeURIComponent('hsl:1113131')}`, label: 'Stop · Sörnäinen (M)' },
    { path: '/disruptions', label: 'Disruptions' },
  ]

  const [path, setPath] = useState(search.path && isAllowedPath(search.path) ? search.path : '/transport/trains')
  const [draft, setDraft] = useState(path)
  const [rep, setRep] = useState<Rep>('markdown')
  const [compare, setCompare] = useState(false)
  const draftValid = isAllowedPath(draft)

  const single = useMutation({ mutationFn: ({ p, r }: { p: string; r: Rep }) => inspect(p, r) })
  const all = useMutation({
    mutationFn: async (p: string) => {
      // Sequential, so timings are not skewed by parallel contention.
      const out: InspectResult[] = []
      for (const r of REP_KEYS) out.push(await inspect(p, r))
      const human = await measureHumanPath(p, out[0]!.bytes)
      return { results: out, human }
    },
  })

  const run = (p = path, r = rep, c = compare) => {
    if (!isAllowedPath(p)) return
    void navigate({ search: { path: p }, replace: true })
    if (c) all.mutate(p)
    else single.mutate({ p, r })
  }

  // Run once on load with the initial selection.
  useEffect(() => {
    run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const choosePath = (p: string) => {
    setPath(p)
    setDraft(p)
    run(p)
  }

  return (
    <>
      <header className="border-b border-border p-4 sm:p-8">
        <p className="label">HTTP representation inspector</p>
        <h1 className="mt-2 font-pixel text-5xl leading-none sm:text-6xl">Agent inspector</h1>
        <p className="mt-4 max-w-2xl text-sm">
          Real requests to this server. Same URL, different <code className="font-mono">Accept</code> header, different representation. Only FinLive's public resources can be requested.
        </p>
      </header>

      <div className="grid lg:grid-cols-12">
        {/* Controls */}
        <section aria-label="Request" className="border-b border-border p-4 sm:p-6 lg:col-span-4 lg:border-r lg:border-b-0">
          <SectionLabel index="01">Resource</SectionLabel>
          <ToggleGroup
            orientation="vertical"
            spacing={0}
            className="mt-3 w-full border border-border"
            aria-label="Preset resources"
            value={presets.some((p) => p.path === path) ? [path] : []}
            onValueChange={([p]) => p && choosePath(p as string)}
          >
            {presets.map((p) => (
              <ToggleGroupItem
                key={p.path}
                value={p.path}
                className="h-auto w-full justify-between gap-2 border-b border-border px-3 py-2 text-left pointer-coarse:h-auto pointer-coarse:min-h-11 normal-case tracking-normal last:border-b-0"
              >
                <span>{p.label}</span>
                <span className="min-w-0 truncate opacity-60">{p.path}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <form
            className="mt-3 grid gap-1"
            onSubmit={(e) => {
              e.preventDefault()
              if (draftValid) choosePath(draft)
            }}
          >
            <Label className="text-caption text-muted-foreground uppercase" htmlFor="custom-path">
              Custom path
            </Label>
            <div className="flex">
              <Input
                id="custom-path"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                aria-invalid={!draftValid}
                aria-describedby="path-help"
                className="h-9 flex-1 pointer-coarse:h-10"
              />
              <Button type="submit" disabled={!draftValid} className="border border-l-0 border-input">
                Use
              </Button>
            </div>
            <p id="path-help" className="font-mono text-meta text-muted-foreground">
              {draftValid ? 'Same-origin public resource' : 'Not allowed: use a public page such as /transport[?…], /transport/vehicles/{id}, /routes/{id}, /stops/{id}, /disruptions, /network or /stations/{code}.'}
            </p>
          </form>

          <SectionLabel index="02" className="mt-6">Representation</SectionLabel>
          <ToggleGroup
            spacing={0}
            className="mt-3 grid w-full grid-cols-3 border border-border"
            aria-label="Accept header"
            disabled={compare}
            value={compare ? [] : [rep]}
            onValueChange={([r]) => {
              if (!r) return
              setRep(r as Rep)
              run(path, r as Rep, false)
            }}
          >
            {REP_KEYS.map((r) => (
              <ToggleGroupItem key={r} value={r} className="h-9 border-border not-last:border-r">
                {REPRESENTATIONS[r].label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Label className="mt-3">
            <Checkbox
              checked={compare}
              onCheckedChange={(checked) => {
                setCompare(checked)
                run(path, rep, checked)
              }}
            />
            Compare all three representations
          </Label>
          <Button className="mt-4 w-full" onClick={() => run()}>
            <Play /> Send request
          </Button>
          <p className="mt-4 font-mono text-meta text-muted-foreground">
            Token counts are estimates (characters ÷ 4). No tokenizer is run, so treat them as rough relative sizes only.
          </p>
        </section>

        {/* Results */}
        <section aria-label="Response" aria-live="polite" className="min-w-0 p-4 sm:p-6 lg:col-span-8">
          {!compare && (
            <>
              {single.isPending && <InspectorSkeleton />}
              {single.isError && <ErrorState error={single.error} onRetry={() => run()} />}
              {single.data && <SingleResult result={single.data} />}
            </>
          )}
          {compare && (
            <>
              {all.isPending && <InspectorSkeleton label="Requesting three representations" compare />}
              {all.isError && <ErrorState error={all.error} onRetry={() => run()} />}
              {all.data && <Comparison results={all.data.results} human={all.data.human} />}
            </>
          )}
        </section>
      </div>
    </>
  )
}

/** Tab triggers as ink cells: the selected one is solid ink, no underline. */
const TAB = 'h-8 flex-none border-y-0 border-l-0 border-r-border px-3 after:hidden hover:text-foreground data-active:bg-foreground! data-active:text-background!'

function Meta({ r }: { r: InspectResult }) {
  const rows: [string, React.ReactNode][] = [
    ['Request', <span key="u" className="break-all">{r.method} {r.url}</span>],
    ['Accept', r.accept],
    ['Status', <span key="s" className={cn(r.status >= 400 && 'text-destructive')}>{r.status} {r.statusText}</span>],
    ['Content-Type', r.contentType ?? '—'],
    ['Vary', r.vary ?? '—'],
    ['Duration', `${r.durationMs.toFixed(0)} ms`],
    ['Body size', `${formatBytes(r.bytes)}${r.transferBytes ? ` (${formatBytes(r.transferBytes)} on the wire)` : ''}`],
    ['Records', r.records ?? '—'],
    ['Data freshness', r.freshness ?? '—'],
    ['Applied filters', <Filters key="f" r={r} />],
    ['Tokens (est.)', `≈ ${r.estimatedTokens.toLocaleString('en')}`],
  ]
  return (
    <div className="border border-border" data-testid="response-meta">
      <Table>
        <TableBody>
          {rows.map(([k, v]) => (
            <TableRow key={k} className="border-border hover:bg-transparent">
              <TableHead scope="row" className="h-auto w-[8.5rem] border-r border-border py-1.5">
                {k}
              </TableHead>
              <TableCell className="whitespace-normal">{v}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function Filters({ r }: { r: InspectResult }) {
  if (r.filters === null) return <>{r.rep === 'html' && r.status < 400 ? 'in later API calls' : '—'}</>
  if (!r.filters.length) return <>none</>
  return <span className="break-all">{r.filters.map(([k, v]) => `${k}=${v}`).join(' · ')}</span>
}

function Headers({ r }: { r: InspectResult }) {
  return (
    <Collapsible className="border border-border" data-testid="response-headers">
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group/headers w-full justify-between border-0 px-3 aria-expanded:bg-transparent" />}>
        Response headers ({r.headers.length})
        <span aria-hidden className="group-aria-expanded/headers:hidden">+</span>
        <span aria-hidden className="hidden group-aria-expanded/headers:inline">−</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t border-border">
        <dl className="grid gap-x-4 gap-y-1 p-3 font-mono text-meta sm:grid-cols-[12rem_1fr]">
          {r.headers.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="break-all max-sm:mb-1">{value}</dd>
            </div>
          ))}
        </dl>
      </CollapsibleContent>
    </Collapsible>
  )
}

function SingleResult({ result: r }: { result: InspectResult }) {
  const canPreview = r.rep !== 'html' && r.status < 500
  const [view, setView] = useState<'raw' | 'preview'>(canPreview ? 'preview' : 'raw')
  return (
    <div className="space-y-4">
      <Meta r={r} />
      <Headers r={r} />
      <Tabs value={view} onValueChange={(v) => setView(v as 'raw' | 'preview')} className="gap-0 border border-border">
        <div className="flex items-center justify-between border-b border-border">
          <TabsList variant="line" aria-label="Body view" className="h-auto gap-0 p-0">
            {(['preview', 'raw'] as const).map((v) => (
              <TabsTrigger key={v} value={v} disabled={v === 'preview' && !canPreview} className={TAB}>
                {v === 'preview' ? (r.rep === 'json' ? 'Tree' : 'Preview') : 'Raw'}
              </TabsTrigger>
            ))}
          </TabsList>
          <CopyButton text={r.body} />
        </div>
        <TabsContent value="preview" className="max-h-[60svh] overflow-auto p-3">
          {canPreview && (r.rep === 'markdown' ? <MarkdownPreview source={r.body} /> : <JsonView body={r.body} />)}
        </TabsContent>
        <TabsContent value="raw" className="max-h-[60svh] overflow-auto p-3">
          <pre className="font-mono text-meta leading-relaxed break-all whitespace-pre-wrap">{r.body}</pre>
        </TabsContent>
      </Tabs>
      {r.rep === 'html' && (
        <p className="font-mono text-meta text-muted-foreground">
          The HTML response is the application shell. The data arrives later through API requests — use comparison mode to see the full cost for a human browser.
        </p>
      )}
    </div>
  )
}

function parseJson(body: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(body) }
  } catch {
    return { ok: false }
  }
}

function JsonView({ body }: { body: string }) {
  const parsed = parseJson(body)
  if (!parsed.ok) return <pre className="font-mono text-meta">{body}</pre>
  return (
    <div className="-ml-4 font-mono text-meta leading-relaxed">
      <JsonTree value={parsed.value} />
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy response'}
    </Button>
  )
}

function Comparison({ results, human }: { results: InspectResult[]; human: HumanPathCost }) {
  const [open, setOpen] = useState<Rep>('markdown')
  const metric = (label: string, f: (r: InspectResult) => React.ReactNode) => (
    <TableRow>
      <TableHead scope="row" className="h-auto py-1.5">
        {label}
      </TableHead>
      {results.map((r) => (
        <TableCell key={r.rep} className="tabular-nums">
          {f(r)}
        </TableCell>
      ))}
    </TableRow>
  )
  return (
    <div className="space-y-6">
      <Table className="min-w-[520px]" data-testid="comparison">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col">Same URL: {results[0]?.url}</TableHead>
            {results.map((r) => (
              <TableHead key={r.rep} scope="col" className="text-foreground">
                {REPRESENTATIONS[r.rep].label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {metric('Status', (r) => r.status)}
          {metric('Content-Type', (r) => r.contentType?.split(';')[0] ?? '—')}
          {metric('Vary', (r) => r.vary ?? '—')}
          {metric('Duration', (r) => `${r.durationMs.toFixed(0)} ms`)}
          {metric('Body', (r) => formatBytes(r.bytes))}
          {metric('Records', (r) => r.records ?? (r.rep === 'html' ? 'in later API calls' : '—'))}
          {metric('Data freshness', (r) => r.freshness ?? (r.rep === 'html' ? 'in later API calls' : '—'))}
          {metric('Applied filters', (r) => <Filters r={r} />)}
          {metric('Tokens (est.)', (r) => `≈ ${r.estimatedTokens.toLocaleString('en')}`)}
        </TableBody>
      </Table>

      <div>
        <SectionLabel index="03">What a browser downloads for the same information</SectionLabel>
        <Table className="mt-3">
          <TableBody>
            <TableRow>
              <TableCell className="whitespace-normal">Initial HTML document</TableCell>
              <TableCell className="text-right tabular-nums">{formatBytes(human.htmlBytes)}</TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="whitespace-normal">
                JavaScript and CSS ({human.assets.count} files, measured in this tab{import.meta.env.DEV ? ', unbundled dev build' : ''})
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatBytes(human.assets.bytes)}
                {human.assets.transferBytes > 0 && <span className="text-muted-foreground"> ({formatBytes(human.assets.transferBytes)} on the wire)</span>}
              </TableCell>
            </TableRow>
            {human.api.map((a) => (
              <TableRow key={a.url}>
                <TableCell className="whitespace-normal">API request {a.url}</TableCell>
                <TableCell className="text-right tabular-nums">{formatBytes(a.bytes)}</TableCell>
              </TableRow>
            ))}
            <TableRow className="border-b border-border font-medium">
              <TableCell>Total (uncompressed)</TableCell>
              <TableCell className="text-right tabular-nums">{formatBytes(human.totalBytes)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <p className="mt-2 font-mono text-meta text-muted-foreground">
          Excludes map style, tiles, glyphs and fonts. The app requests more data than one agent response because it renders extra views (counts, filter options, station layer), so this is not a like-for-like efficiency claim. For a full page-load measurement run <code>pnpm bench:human</code> (Playwright).
        </p>
      </div>

      <Tabs value={open} onValueChange={(v) => setOpen(v as Rep)} className="gap-0 border border-border">
        <TabsList variant="line" aria-label="Response body" className="h-auto w-full justify-start gap-0 border-b border-border p-0">
          {results.map((r) => (
            <TabsTrigger key={r.rep} value={r.rep} className={TAB}>
              {REPRESENTATIONS[r.rep].label}
            </TabsTrigger>
          ))}
        </TabsList>
        {results.map((r) => (
          <TabsContent key={r.rep} value={r.rep}>
            <Headers r={r} />
            <pre tabIndex={0} className="max-h-[50svh] overflow-auto p-3 font-mono text-meta leading-relaxed break-all whitespace-pre-wrap">{r.body}</pre>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}
