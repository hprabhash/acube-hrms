"use client";
// The design export's "Keyboard shortcuts" dialog (Main.dc.html lines 1220-1235;
// IMP-075), opened from the account menu or with Ctrl /. It lists only shortcuts the
// app implements.
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "./kbd";

const SHORTCUTS: { what: string; keys: string[] }[] = [
  { what: "Search and commands", keys: ["Ctrl", "K"] },
  { what: "Collapse or expand the sidebar", keys: ["Ctrl", "B"] },
  { what: "Switch light or dark theme", keys: ["Ctrl", "Shift", "L"] },
  { what: "Keyboard shortcuts", keys: ["Ctrl", "/"] },
  { what: "Move through search results", keys: ["↑", "↓"] },
  { what: "Open the selected result", keys: ["Enter"] },
  { what: "Close a dialog, menu or drawer", keys: ["Esc"] },
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[440px]">
        <DialogTitle>Keyboard shortcuts</DialogTitle>
        <DialogDescription>On a Mac, use Cmd in place of Ctrl.</DialogDescription>
        <dl className="text-[13px]">
          {SHORTCUTS.map((s, i) => (
            <div
              key={s.what}
              className={`flex items-center justify-between gap-4 py-[9px] ${i < SHORTCUTS.length - 1 ? "border-b border-ac-border" : ""}`}
            >
              <dt className="text-ac-fg">{s.what}</dt>
              <dd className="m-0 inline-flex gap-1" aria-label={s.keys.join(" ")}>
                {s.keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
