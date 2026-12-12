import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

// Pressing pushes the button into its shadow.
const raisedClasses = "shadow-hard active:translate-1 active:shadow-none disabled:shadow-none"

// A fill that differs from its edge bleeds past it at fractional zoom on dark surfaces; `bg-clip-padding` stops that.
const buttonBase = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-none border border-transparent font-sans text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-[color,background-color,border-color,translate,box-shadow] duration-100 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "border-2 border-primary-foreground dark:bg-clip-padding bg-primary text-primary-foreground hover:bg-foreground hover:text-background",
        // The main action on a page, always raised. Yellow in light mode, black with a yellow edge in dark mode.
        signal: `border-2 border-primary-foreground bg-primary text-primary-foreground hover:bg-foreground hover:text-background dark:border-primary dark:bg-inverse dark:bg-clip-padding dark:hover:bg-clip-border dark:text-inverse-foreground dark:[--hard-shadow:var(--primary)] dark:hover:bg-primary dark:hover:text-primary-foreground ${raisedClasses}`,
        // Black with a yellow edge in both themes.
        inverse:
          "border-2 border-primary bg-inverse bg-clip-padding hover:bg-clip-border text-inverse-foreground [--hard-shadow:var(--primary)] hover:bg-primary hover:text-primary-foreground",
        outline: "border-2 border-border bg-background text-foreground hover:bg-foreground hover:text-background aria-pressed:bg-foreground aria-pressed:text-background aria-expanded:bg-foreground aria-expanded:text-background",
        secondary: "bg-secondary text-secondary-foreground hover:bg-foreground hover:text-background",
        ghost: "text-foreground hover:bg-accent aria-pressed:bg-accent aria-expanded:bg-accent",
        destructive: "bg-destructive text-destructive-foreground hover:bg-foreground hover:text-background",
        link: "normal-case tracking-normal text-sm font-normal text-foreground underline underline-offset-4 decoration-1 hover:decoration-2",
      },
      size: {
        default: "h-9 gap-2 px-4 pointer-coarse:min-h-10",
        xs: "h-6 gap-1 px-2 text-meta pointer-coarse:min-h-9 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 px-3 pointer-coarse:min-h-10",
        lg: "h-11 gap-2 px-6 text-sm",
        // Icon buttons sit next to toggles and inputs, so they keep the thin border.
        icon: "size-9 border pointer-coarse:size-10",
        "icon-xs": "size-6 border pointer-coarse:size-9 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8 border pointer-coarse:size-10",
        "icon-lg": "size-11 border",
      },
      /** Solid offset shadow. For `default`, `outline` and `inverse`; `signal` always has it. */
      raised: {
        true: raisedClasses,
      },
    },
    // Text links line up with the text around them; the size padding would indent them.
    compoundVariants: [{ variant: "link", class: "px-0" }],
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
  raised,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonBase>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={buttonVariants({ variant, size, raised, className })}
      {...props}
    />
  )
}

export { Button, buttonVariants }
