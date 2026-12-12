import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonBase = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-none border border-transparent font-mono text-xs uppercase tracking-wider whitespace-nowrap transition-[color,background-color,border-color] duration-100 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "border-primary-foreground bg-primary text-primary-foreground hover:bg-foreground hover:text-background",
        // The main action on a page: the one place with the hard shadow. Pressing pushes it into the shadow.
        signal:
          "border-primary-foreground bg-primary text-primary-foreground shadow-hard transition-[color,background-color,border-color,translate,box-shadow] hover:bg-foreground hover:text-background active:translate-1 active:shadow-none disabled:shadow-none",
        outline: "border-border bg-transparent text-foreground hover:bg-foreground hover:text-background aria-pressed:bg-foreground aria-pressed:text-background aria-expanded:bg-foreground aria-expanded:text-background",
        secondary: "bg-secondary text-secondary-foreground hover:bg-foreground hover:text-background",
        ghost: "text-foreground hover:bg-accent aria-pressed:bg-accent aria-expanded:bg-accent",
        destructive: "bg-destructive text-destructive-foreground hover:bg-foreground hover:text-background",
        link: "h-auto px-0 normal-case tracking-normal font-sans text-sm text-foreground underline underline-offset-4 decoration-1 hover:decoration-2",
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

/** Variant classes merged with tailwind-merge, so `border-border` beats the base `border-transparent` on links too. */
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
