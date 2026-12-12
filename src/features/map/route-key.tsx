import { cn } from '@/lib/utils'

/** Legend key for a route line: yellow with the same black casing the map draws, so it reads on white. */
export function RouteKey({ dashed }: { dashed?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn('inline-block h-[5px] w-4 shrink-0 border-y border-primary-foreground bg-primary', dashed && 'bg-[repeating-linear-gradient(90deg,var(--primary)_0_5px,var(--primary-foreground)_5px_7px)]')}
    />
  )
}
