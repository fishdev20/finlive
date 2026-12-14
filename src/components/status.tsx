import type { Freshness, OperationalStatus } from '@shared/domain'
import { cn } from '@/lib/utils'
import { STATUS_LABEL, formatAge, formatClock } from '@/lib/format'
import { useNow } from '@/lib/use-now'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'

/** shadcn Spinner (the pixel glyph) with a caption, announced politely. */
export function PixelLoader({ label = 'Loading', className }: { label?: string; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn('inline-flex items-center gap-3', className)}>
      <Spinner role={undefined} aria-label={undefined} aria-hidden className="size-[19px] text-foreground" />
      <span className="label">{label}</span>
    </div>
  )
}

type LiveState = 'live' | 'stale' | 'error' | 'paused' | 'loading'

const LIVE_STYLE: Record<LiveState, string> = {
  live: 'bg-health-ok animate-blink',
  stale: 'bg-health-stale',
  error: 'border-2 border-health-error bg-transparent',
  paused: 'bg-foreground',
  loading: 'bg-muted-foreground animate-pixel',
}

const LIVE_TEXT: Record<LiveState, string> = { live: 'Live', stale: 'Stale', error: 'Offline', paused: 'Paused', loading: 'Connecting' }

export function LiveDot({ state, className }: { state: LiveState; className?: string }) {
  return <span aria-hidden className={cn('inline-block size-2 shrink-0', LIVE_STYLE[state], className)} />
}

/** Live/stale/offline square + observation and fetch times. */
export function FreshnessIndicator({
  freshness,
  error,
  paused,
  compact,
  className,
}: {
  freshness: Freshness | undefined
  error?: boolean
  paused?: boolean
  compact?: boolean
  className?: string
}) {
  const now = useNow(1000)
  const state: LiveState = !freshness ? (error ? 'error' : 'loading') : error ? 'error' : freshness.stale ? 'stale' : paused ? 'paused' : 'live'
  const at = freshness?.observedAt ?? freshness?.fetchedAt
  return (
    <div className={cn('flex items-center gap-2 font-mono text-xs', className)} aria-live="polite">
      <LiveDot state={state} />
      <span className="uppercase tracking-wider">{LIVE_TEXT[state]}</span>
      {at && (
        <span className="text-muted-foreground">
          {compact ? formatAge(at, now) : <>Observed {formatClock(at)} · {formatAge(at, now)}</>}
        </span>
      )}
      {freshness?.stale && !compact && <span className="text-muted-foreground">· provider refresh failed, showing last snapshot</span>}
    </div>
  )
}

export function StatusBadge({ status, className }: { status: OperationalStatus; className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        status === 'on_time' && 'border-status-on-time text-status-on-time',
        status === 'delayed' && 'border-status-delayed bg-status-delayed text-status-delayed-foreground',
        status === 'cancelled' && 'border-status-cancelled text-status-cancelled line-through',
        status === 'unknown' && 'border-dashed border-status-unknown text-status-unknown',
        className,
      )}
    >
      <StatusGlyph status={status} className="border-current" />
      {STATUS_LABEL[status]}
    </Badge>
  )
}

/** The same square glyphs the map uses, so the legend reads across the app. */
export function StatusGlyph({ status, selected, className }: { status: OperationalStatus; selected?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block size-2.5 shrink-0',
        selected
          ? 'border border-primary-foreground bg-primary'
          : status === 'on_time'
            ? 'bg-current'
            : status === 'delayed'
              ? 'border-2 border-status-delayed'
              : status === 'cancelled'
                ? 'border border-status-cancelled text-status-cancelled bg-[linear-gradient(45deg,transparent_45%,currentColor_45%,currentColor_55%,transparent_55%)]'
                : 'bg-current opacity-55',
        className,
      )}
    />
  )
}

export function Stat({
  label,
  value,
  hint,
  pixel,
  accent,
  loading,
  className,
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  pixel?: boolean
  accent?: boolean
  loading?: boolean
  className?: string
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-2 border-border p-4 md:first:pl-8', className)}>
      <span className="label">{label}</span>
      <span className={cn('truncate tabular-nums', pixel ? 'font-pixel text-[2.5rem] leading-none' : 'font-mono text-2xl', accent && 'text-warning')}>
        {loading ? (
          // One line high in the value's own type, so the value arrives without a shift.
          <span className="flex h-lh items-center">
            <Skeleton variant={pixel ? 'pixel' : 'default'} className={pixel ? 'h-8 w-16' : 'h-5 w-24'} aria-hidden />
            <span className="sr-only">loading</span>
          </span>
        ) : (
          value
        )}
      </span>
      {hint && <span className="font-mono text-meta text-muted-foreground">{hint}</span>}
    </div>
  )
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const message = error instanceof Error ? error.message : 'Something went wrong'
  return (
    <Alert className={cn('gap-2', className)}>
      <AlertTitle className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider">
        <LiveDot state="error" />
        Data unavailable
      </AlertTitle>
      <AlertDescription className="max-w-prose text-foreground">{message}</AlertDescription>
      {onRetry && (
        <AlertAction className="static mt-1">
          <Button variant="link" onClick={onRetry}>
            Retry
          </Button>
        </AlertAction>
      )}
    </Alert>
  )
}

export function SectionLabel({ index, children, className }: { index?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-baseline gap-3 border-t border-border pt-2', className)}>
      {index && <span className="font-mono text-caption text-muted-foreground">{index}</span>}
      <h2 className="label text-foreground">{children}</h2>
    </div>
  )
}
