import { cn } from "@/lib/utils"

/**
 * shadcn Spinner, customised to the Tactical Print glyph: a 3×3 pixel grid
 * that flickers in steps (static under reduced motion) instead of a rotating icon.
 */
function Spinner({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("grid size-[19px] shrink-0 grid-cols-3 gap-[2px]", className)}
      {...props}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} aria-hidden className="animate-pixel bg-current" style={{ animationDelay: `${((i * 7) % 9) * 100}ms` }} />
      ))}
    </span>
  )
}

export { Spinner }
