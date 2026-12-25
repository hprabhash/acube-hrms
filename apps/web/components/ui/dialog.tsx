"use client"

import * as React from "react"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { cn } from "@/lib/utils"
import { isInToaster, ToasterFocusBranch } from "@/components/app/toast"

/** The export's glass surface (Main.dc.html L137: .cmdin and .drawer; UX-A-015): --ac-glass, a 22px
 * blur saturated 1.6, and --ac-glass-border. Written as utilities so it replaces the card colours. */
export const GLASS = "border-ac-glass-border bg-ac-glass backdrop-blur-[22px] backdrop-saturate-[1.6]"

function Dialog(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogContent({
  className,
  children,
  glass = false,
  onInteractOutside,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  /** The export's glass surface (Main.dc.html .cmdin; UX-A-015), as the shortcuts dialog uses. */
  glass?: boolean
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-(--ac-scrim) backdrop-blur-[3px] backdrop-saturate-[1.1] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100svh-32px)] w-[calc(100vw-32px)] max-w-[480px] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-[16px] border border-ac-border bg-ac-card p-5 text-ac-fg shadow-lg outline-none motion-dialog data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
          className,
          glass && GLASS
        )}
        // A click in a toast (Undo, Retry) is not a click outside the dialog (D-68).
        onInteractOutside={(e) => {
          if (isInToaster(e.target)) e.preventDefault()
          onInteractOutside?.(e)
        }}
        {...props}
      >
        {children}
        <ToasterFocusBranch />
        <DialogPrimitive.Close className="absolute top-4 right-4 rounded-md p-1 text-ac-muted outline-none hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
          <XIcon className="size-4" aria-hidden="true" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn("pr-8 text-[17px] leading-6 font-semibold text-ac-fg", className)} {...props} />
}

function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn("text-[13px] leading-5 text-ac-muted", className)} {...props} />
}

export { Dialog, DialogContent, DialogTitle, DialogDescription }
