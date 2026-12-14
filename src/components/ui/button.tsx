import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

// `primary` and `secondary` always have their shadow, so they keep their colours and sink on hover,
// then all the way on a press. The pseudo-element covers the place a button moved from, so it
// does not flicker at its top left edge. Every other button only changes its background.
const raisedClasses =
  "relative shadow-hard hover:translate-[3px] hover:shadow-[1px_1px_0_0_var(--hard-shadow)] hover:before:absolute hover:before:-top-1.5 hover:before:-left-1.5 hover:before:right-0 hover:before:bottom-0 active:translate-1 active:shadow-none disabled:shadow-none"

// A yellow line under the words that grows into a full yellow fill. On touch screens the
// pseudo-element makes the target taller without moving the line away from the words.
const linkClasses =
  "relative h-auto min-h-7 border-0 px-1.5 py-1 text-left whitespace-normal text-foreground bg-linear-to-r from-primary to-primary bg-size-[100%_2px] bg-bottom bg-no-repeat transition-[color,background-size] duration-200 ease-out hover:bg-size-[100%_100%] hover:text-primary-foreground active:bg-size-[100%_100%] active:text-primary-foreground pointer-coarse:min-h-7 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1.5"

// A fill that differs from its edge bleeds past it at fractional zoom on dark surfaces; `bg-clip-padding` stops that.
const buttonBase = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-none border border-transparent font-sans text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-[color,background-color,border-color,translate,box-shadow] duration-100 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        // Solid: the action of a form or panel.
        default: "border-transparent bg-foreground text-background hover:bg-foreground/80",
        // The main action on a page. Yellow in light mode, black with yellow in dark mode.
        primary: `border-2 border-primary-foreground bg-primary text-primary-foreground dark:border-primary dark:bg-inverse dark:bg-clip-padding dark:text-primary dark:[--hard-shadow:var(--primary)] ${raisedClasses}`,
        // Beside `primary`, as the second choice. White in light mode, light grey in dark mode.
        secondary: `border-2 border-border bg-raised text-raised-foreground dark:border-raised [--hard-shadow:var(--raised-shadow)] ${raisedClasses}`,
        // Everything else.
        outline: "border-border bg-background text-foreground hover:bg-accent dark:border-muted-foreground aria-pressed:bg-foreground aria-pressed:text-background aria-expanded:bg-foreground aria-expanded:text-background",
        // Small steps, such as previous and next. The current one (aria-current or aria-pressed) is black, or yellow in dark mode.
        subtle: "border-border-subtle bg-background text-foreground hover:bg-accent dark:border-card dark:bg-card dark:hover:bg-accent aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background aria-[current]:border-foreground aria-[current]:bg-foreground aria-[current]:text-background dark:aria-pressed:border-primary dark:aria-pressed:bg-primary dark:aria-pressed:text-primary-foreground dark:aria-[current]:border-primary dark:aria-[current]:bg-primary dark:aria-[current]:text-primary-foreground",
        ghost: "text-foreground hover:bg-accent aria-pressed:bg-accent aria-expanded:bg-accent",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/85",
        link: "",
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
    },
    // Here rather than in `variant`, because they replace the height and padding of `size`.
    compoundVariants: [
      { variant: "link", class: linkClasses },
      { variant: "link", size: "xs", class: "min-h-6 pointer-coarse:min-h-6" },
    ],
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
