import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CircleHelp, Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { ServiceAlert, TransportMode } from '@shared/domain'
import { queries } from '@/lib/api'
import { MODE_PLURAL, formatTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ErrorState, FreshnessIndicator, PixelLoader, Stat } from '@/components/status'
import { ModeGlyph, Warnings } from './common'

const MODES: TransportMode[] = ['metro', 'tram', 'train', 'bus', 'ferry']
const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Helsinki', day: 'numeric', month: 'short' })
const when = (iso: string | null) => (iso ? `${dateFmt.format(new Date(iso))} ${formatTime(iso)}` : 'open')

type Severity = ServiceAlert['severity']

/** Most serious first. Every severity has its own icon and word, so colour is never the only sign. */
const SEVERITY: Record<Severity, { rank: number; label: string; icon: LucideIcon; text: string; card: string; band: string }> = {
  severe: { rank: 0, label: 'Severe', icon: OctagonAlert, text: 'text-destructive', card: 'border-destructive bg-destructive/5', band: 'border-destructive bg-destructive text-destructive-foreground' },
  warning: { rank: 1, label: 'Warning', icon: TriangleAlert, text: 'text-warning', card: 'border-warning bg-warning/5', band: 'border-warning bg-warning text-warning-foreground' },
  info: { rank: 2, label: 'Info', icon: Info, text: 'text-info', card: 'border-info bg-info/5', band: 'border-info bg-info text-info-foreground' },
  unknown: { rank: 3, label: 'Unrated', icon: CircleHelp, text: 'text-foreground', card: 'border-border', band: 'border-border bg-muted text-foreground' },
}

/** Icon of a severity, named for screen readers. */
export function SeverityIcon({ severity, className }: { severity: Severity; className?: string }) {
  const { icon: Icon, label, text } = SEVERITY[severity]
  return <Icon role="img" aria-label={label} className={cn('size-3.5 shrink-0', text, className)} />
}

/** Figure in the colour of its severity. Zero stays neutral: there is nothing to look at. */
function SeverityStat({ severity, count }: { severity: Severity; count: number }) {
  const { label, icon: Icon, text } = SEVERITY[severity]
  return (
    <Stat
      label={label}
      value={
        <span className={cn('inline-flex items-center gap-3', count > 0 && text)}>
          {count}
          <Icon aria-hidden className={cn('size-7', count === 0 && 'text-muted-foreground')} />
        </span>
      }
      pixel
    />
  )
}

/**
 * Provider alert text is rendered as plain text (React escapes it); links are
 * only made from the alert's own URL field, and only for http(s).
 */
export function AlertList({ alerts, empty = 'No alerts.', className }: { alerts: ServiceAlert[]; empty?: string; className?: string }) {
  if (alerts.length === 0) return <p className="mt-3 font-mono text-xs">{empty}</p>
  const sorted = [...alerts].sort((a, b) => Number(b.active) - Number(a.active) || SEVERITY[a.severity].rank - SEVERITY[b.severity].rank)
  return (
    <ul className={cn('mt-3 grid gap-3', className)}>
      {sorted.map((a) => {
        const { label, icon: Icon, text, card, band } = SEVERITY[a.severity]
        return (
          <li key={a.id} className={cn('border', card, !a.active && 'border-dashed bg-transparent')}>
            {/* Solid while the notice applies, outlined when it does not. */}
            <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-2 font-mono text-meta', band, !a.active && ['border-dashed bg-transparent', text])}>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider">
                <Icon aria-hidden className="size-4" /> {label}
              </span>
              {a.effect && <span>{a.effect.replace(/_/g, ' ').toLowerCase()}</span>}
              <span className="ml-auto tabular-nums max-sm:ml-0">
                {when(a.activeFrom)} → {when(a.activeUntil)}
                {!a.active && ' · not active now'}
              </span>
            </div>
            <div className="p-3">
              <h3 className="text-sm font-medium">{a.header ?? '(no title)'}</h3>
              {a.description && <p className="mt-1 text-sm whitespace-pre-line text-muted-foreground">{a.description}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-meta">
                {a.modes.map((m) => (
                  <span key={m} className="inline-flex items-center gap-1">
                    <ModeGlyph mode={m} /> {m}
                  </span>
                ))}
                {a.routes.slice(0, 12).map((r) => (
                  <Link key={r} to="/routes/$id" params={{ id: r }} className="underline underline-offset-2">
                    {r.replace(/^hsl:/, '')}
                  </Link>
                ))}
                {a.routes.length > 12 && <span>+{a.routes.length - 12} routes</span>}
                {a.stops.slice(0, 6).map((s) => (
                  <Link key={s} to="/stops/$id" params={{ id: s }} className="underline underline-offset-2">
                    stop {s.replace(/^hsl:/, '')}
                  </Link>
                ))}
                {a.url && /^https?:\/\//.test(a.url) && (
                  <a href={a.url} rel="noopener noreferrer nofollow" target="_blank" className="underline underline-offset-2">
                    hsl.fi notice
                  </a>
                )}
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function DisruptionsPage() {
  const [mode, setMode] = useState<TransportMode | 'all'>('all')
  const [include, setInclude] = useState<'active' | 'all'>('active')
  const q = useQuery(queries.disruptions({ mode: mode === 'all' ? undefined : mode, include }))
  return (
    <>
      <header className="flex flex-col gap-4 border-b border-border p-4 sm:p-8">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label">HSL · GTFS Realtime service alerts</p>
            <FreshnessIndicator freshness={q.data?.freshness} error={q.isError} />
          </div>
          <h1 className="mt-2 font-pixel text-5xl leading-none sm:text-6xl">Disruptions</h1>
        </div>
        <p className="max-w-prose text-sm">Service alerts published by HSL, most serious first, with the text as received. Railway traffic notices from Digitraffic are not included yet.</p>
        <div className="flex flex-wrap gap-4">
          <ToggleGroup variant="outline" size="sm" spacing={1} className="flex-wrap" aria-label="Mode" value={[mode]} onValueChange={([m]) => setMode((m as TransportMode | undefined) ?? 'all')}>
            <ToggleGroupItem value="all">All modes</ToggleGroupItem>
            {MODES.map((m) => (
              <ToggleGroupItem key={m} value={m} className="gap-1.5">
                <ModeGlyph mode={m} /> {MODE_PLURAL[m]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup variant="outline" size="sm" spacing={1} className="flex-wrap" aria-label="Period" value={[include]} onValueChange={([v]) => setInclude((v as 'active' | 'all' | undefined) ?? 'active')}>
            <ToggleGroupItem value="active">Active now</ToggleGroupItem>
            <ToggleGroupItem value="all">All published</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </header>
      {q.data && (
        <div className="grid grid-cols-2 border-b border-border md:grid-cols-4 [&>*:not(:last-child)]:border-r [&>*]:border-border max-md:[&>*:nth-child(2n)]:border-r-0 max-md:[&>*:nth-child(-n+2)]:border-b">
          <Stat
            label="Listed"
            value={q.data.summary.matched}
            pixel
            hint={`${q.data.summary.active} active now${q.data.summary.bySeverity.unknown ? ` · ${q.data.summary.bySeverity.unknown} unrated` : ''}`}
          />
          <SeverityStat severity="severe" count={q.data.summary.bySeverity.severe} />
          <SeverityStat severity="warning" count={q.data.summary.bySeverity.warning} />
          <SeverityStat severity="info" count={q.data.summary.bySeverity.info} />
        </div>
      )}
      <div className="p-4 sm:p-8">
        {q.isPending && <PixelLoader label="Loading alerts" />}
        {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
        <Warnings warnings={q.data?.warnings} className="mb-3" />
        {q.data && <AlertList className="mt-0 lg:grid-cols-2" alerts={q.data.data} empty={include === 'active' ? 'No active alerts.' : 'No alerts published.'} />}
      </div>
    </>
  )
}
