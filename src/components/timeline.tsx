import { cn } from '@/lib/utils'

/** Where a stop is on the journey. `current`: the next stop, or the one the train stands at. */
export type TimelineState = 'passed' | 'current' | 'ahead' | 'cancelled'
/** A stretch of line between two stops. `active`: the one being travelled now. */
export type TimelineTrack = 'passed' | 'active' | 'ahead'

const TRACK: Record<TimelineTrack, string> = {
  passed: 'bg-foreground',
  // Yellow in a black casing, like the route line on the map.
  active: 'border-x border-primary-foreground bg-primary',
  ahead: 'border-l-2 border-dashed border-muted-foreground',
}

const NODE: Record<TimelineState, string> = {
  passed: 'size-2.5 bg-foreground',
  current: 'size-4 border-2 border-primary-foreground bg-primary dark:outline dark:outline-primary',
  ahead: 'size-2.5 border-2 border-muted-foreground bg-background',
  cancelled: 'size-2.5 border-2 border-status-cancelled bg-background',
}

const Track = ({ track, className }: { track: TimelineTrack; className: string }) => (
  <span className={cn('absolute left-1/2 -translate-x-1/2', track === 'passed' ? 'w-0.5' : track === 'active' ? 'w-1.5' : 'w-0', TRACK[track], className)} />
)

/**
 * One stop of a vertical timeline: the node and the line above and below it.
 * Put it in a `relative` row with `pl-9`; the pieces of neighbouring rows join up.
 * It is decoration, so the row must also say its state in words.
 */
export function TimelineStop({ state, before, after, className }: { state: TimelineState; before?: TimelineTrack; after?: TimelineTrack; className?: string }) {
  return (
    <span aria-hidden data-slot="timeline-stop" data-state={state} className={cn('absolute inset-y-0 left-2 w-4', className)}>
      {before && <Track track={before} className="top-0 bottom-1/2" />}
      {/* One pixel further than the row, to cover the rule between rows. */}
      {after && <Track track={after} className="top-1/2 -bottom-px" />}
      {/* Stations are circles on the map too. */}
      <span className={cn('absolute top-1/2 left-1/2 -translate-1/2 rounded-full', NODE[state])} />
    </span>
  )
}
