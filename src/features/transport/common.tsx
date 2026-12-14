/**
 * Shared pieces of the Phase 2 transport pages: mode glyphs that match the
 * map sprites, partial-data warnings and identity badges.
 */
import type { IdentityResolution, OperationalStatus, TransportMode } from '@shared/domain'
import { cn } from '@/lib/utils'
import { modeLabel } from '@/lib/format'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'

/** CSS version of the map sprite for a mode (see transit-sprites.ts). */
export function ModeGlyph({ mode, status = 'on_time', selected, className }: { mode: TransportMode | null; status?: OperationalStatus; selected?: boolean; className?: string }) {
  const fill = selected
    ? 'bg-primary border border-primary-foreground'
    : status === 'on_time'
      ? 'bg-current'
      : status === 'delayed'
        ? 'border-2 border-status-delayed'
        : status === 'cancelled'
          ? 'border border-status-cancelled'
          : 'bg-current opacity-55'
  const shape =
    mode === 'bus'
      ? 'rounded-full'
      : mode === 'tram'
        ? 'rotate-45 scale-[0.8]'
        : mode === 'ferry'
          ? '[clip-path:polygon(0_10%,100%_10%,50%_100%)]'
          : ''
  if (mode === null)
    return <span aria-hidden className={cn("inline-grid size-2.5 shrink-0 place-items-center border border-dashed border-current text-[7px] leading-none after:content-['?']", className)} />
  return (
    <span aria-hidden className={cn('relative inline-grid size-2.5 shrink-0 place-items-center', fill, shape, className)}>
      {/* Drawn as generated content so it never becomes part of the text of the row. */}
      {mode === 'metro' && <span className="font-mono text-[7px] leading-none font-bold text-white mix-blend-difference after:content-['M']" />}
    </span>
  )
}

export function ModeTag({ mode, className }: { mode: TransportMode | null; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <ModeGlyph mode={mode} />
      {modeLabel(mode)}
    </span>
  )
}

/** Partial-data warnings from the resource document. Nothing is rendered when the data is complete. */
export function Warnings({ warnings, className }: { warnings: string[] | undefined; className?: string }) {
  if (!warnings?.length) return null
  return (
    <Alert className={cn('gap-1', className)} role="status">
      <AlertTitle className="font-mono text-xs uppercase tracking-wider">Partial data</AlertTitle>
      <AlertDescription className="text-foreground">
        <ul className="list-disc space-y-0.5 pl-4 text-xs">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  )
}

const IDENTITY_LABEL: Record<IdentityResolution, string> = {
  single: 'One provider',
  merged: 'Merged: 2 providers',
  ambiguous: 'Ambiguous match',
  conflict: 'Not merged: conflict',
}

export function IdentityBadge({ identity, className }: { identity: IdentityResolution; className?: string }) {
  return (
    <Badge variant="outline" className={cn(identity === 'single' ? 'border-border-subtle' : 'border-border', (identity === 'ambiguous' || identity === 'conflict') && 'border-dashed', className)}>
      {IDENTITY_LABEL[identity]}
    </Badge>
  )
}
