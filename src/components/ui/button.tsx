import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonBase = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-none border border-transparent font-mono text-xs uppercase tracking-wider whitespace-nowrap transition-[color,background-color,border-color] duration-100 outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-signal hover:text-ink",
        signal: "bg-signal text-ink hover:bg-ink hover:text-paper",
        outline: "border-ink bg-transparent text-ink hover:bg-ink hover:text-paper aria-pressed:bg-ink aria-pressed:text-paper aria-expanded:bg-ink aria-expanded:text-paper",
        secondary: "bg-secondary text-secondary-foreground hover:bg-ink hover:text-paper",
        ghost: "text-ink hover:bg-surface aria-pressed:bg-surface aria-expanded:bg-surface",
        destructive: "bg-destructive text-paper hover:bg-ink",
        link: "h-auto px-0 normal-case tracking-normal font-sans text-sm text-ink underline underline-offset-4 decoration-1 hover:decoration-signal hover:decoration-2",
      },
      size: {
        default: "h-9 gap-2 px-4 pointer-coarse:min-h-10",
        xs: "h-6 gap-1 px-2 text-meta pointer-coarse:min-h-9 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 px-3 pointer-coarse:min-h-10",
        lg: "h-11 gap-2 px-6 text-sm",
        icon: "size-9 pointer-coarse:size-10",
        "icon-xs": "size-6 pointer-coarse:size-9 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8 pointer-coarse:size-10",
        "icon-lg": "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/** Variant classes merged with tailwind-merge, so `border-ink` beats the base `border-transparent` on links too. */
const buttonVariants = (...args: Parameters<typeof buttonBase>) => cn(buttonBase(...args))

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonBase>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={buttonVariants({ variant, size, className })}
      {...props}
    />
  )
}

export { Button, buttonVariants }
