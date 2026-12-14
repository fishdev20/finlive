import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

/**
 * shadcn Skeleton with FinLive variants. See docs/LOADING_STATES.md.
 * Every variant is still under reduced motion, and the scan line is not drawn.
 */
const skeletonVariants = cva("rounded-none bg-skeleton", {
  variants: {
    variant: {
      // Text and values.
      default: "motion-safe:animate-pulse",
      // The main item of a view, once: a thin yellow line passes over it.
      scan: "relative overflow-hidden motion-safe:after:absolute motion-safe:after:inset-0 motion-safe:after:-translate-x-full motion-safe:after:animate-scan motion-safe:after:texture-scan",
      // Areas that will hold a map or a picture, and unavailable content.
      hatch: "texture-hatch",
      // Large figures set in Geist Pixel.
      pixel: "relative after:absolute after:inset-0 after:texture-pixels motion-safe:after:animate-pixel motion-safe:after:[animation-duration:1.8s]",
      // Repeated rows, so long lists stay calm.
      static: "",
    },
  },
  defaultVariants: {
    variant: "default",
  },
})

function Skeleton({ className, variant, ...props }: React.ComponentProps<"div"> & VariantProps<typeof skeletonVariants>) {
  return <div data-slot="skeleton" data-variant={variant ?? "default"} className={cn(skeletonVariants({ variant }), className)} {...props} />
}

export { Skeleton, skeletonVariants }
