import { cn } from "@/lib/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      // The design's shimmer (DesignSystem.dc.html L216), not a pulse; off under reduced motion.
      className={cn("ac-shimmer rounded-md", className)}
      {...props}
    />
  )
}

export { Skeleton }
