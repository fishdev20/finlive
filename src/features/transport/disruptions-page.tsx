import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ServiceAlert, TransportMode } from '@shared/domain'
import { queries } from '@/lib/api'
import { MODE_PLURAL, formatTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ErrorState, FreshnessIndicator, PixelLoader, Stat } from '@/components/status'
import { ModeGlyph, Warnings } from './common'

const MODES: TransportMode[] = ['metro', 'tram', 'train', 'bus', 'ferry']
const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Helsinki', day: 'numeric', month: 'short' })
const when = (iso: string | null) => (iso ? `${dateFmt.format(new Date(iso))} ${formatTime(iso)}` : 'open')

/**
 * Provider alert text is rendered as plain text (React escapes it); links are
 * only made from the alert's own URL field, and only for http(s).
 */
export function AlertList({ alerts, empty = 'No alerts.', className }: { alerts: ServiceAlert[]; empty?: string; className?: string }) {
  if (alerts.length === 0) return <p className="mt-3 font-mono text-xs">{empty}</p>
  return (
    <ul className={cn('mt-3 grid gap-3', className)}>
      {alerts.map((a) => (
        <li key={a.id} className={cn('border border-border p-3', !a.active && 'border-dashed opacity-80')}>
          <div className="flex flex-wrap items-center gap-2 font-mono text-meta">
            <Badge variant="outline" className={cn(a.severity === 'warning' && 'border-warning bg-warning text-warning-foreground', a.severity === 'severe' && 'border-destructive bg-destructive text-destructive-foreground')}>
              {a.severity}
            </Badge>
            {a.effect && <span>{a.effect.replace(/_/g, ' ').toLowerCase()}</span>}
            <span className="text-muted-foreground">
              {when(a.activeFrom)} → {when(a.activeUntil)}
              {!a.active && ' · not active now'}
            </span>
          </div>
          <h3 className="mt-2 text-sm font-medium">{a.header ?? '(no title)'}</h3>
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
        </li>
      ))}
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
        <p className="max-w-prose text-sm">Service alerts published by HSL, shown as received. Railway traffic notices from Digitraffic are not included yet.</p>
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
        <div className="grid grid-cols-3 border-b border-border [&>*:not(:last-child)]:border-r [&>*]:border-border">
          <Stat label="Listed" value={q.data.summary.matched} pixel />
          <Stat label="Active now" value={q.data.summary.active} pixel />
          <Stat label="Warning or severe" value={q.data.summary.bySeverity.warning + q.data.summary.bySeverity.severe} pixel accent={q.data.summary.bySeverity.warning + q.data.summary.bySeverity.severe > 0} />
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
