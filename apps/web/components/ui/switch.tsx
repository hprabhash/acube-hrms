"use client"

import * as React from "react"
import { Switch as SwitchPrimitive } from "radix-ui"
import { cn } from "@/lib/utils"

function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent shadow-xs transition-colors duration-200 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-ac-primary data-[state=unchecked]:bg-ac-border-strong motion-reduce:transition-none",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-4 rounded-full bg-white ring-0 transition-transform duration-250 ease-(--ease-spring) data-[state=checked]:translate-x-[calc(100%-1px)] data-[state=unchecked]:translate-x-px motion-reduce:transition-none"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
