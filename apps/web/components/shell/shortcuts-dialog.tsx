"use client";
// The design export's "Keyboard shortcuts" dialog (Main.dc.html lines 1220-1235;
// IMP-075), opened from the account menu or with Ctrl /. It lists only shortcuts the
// app implements. UX-A-016: 420px on the export's glass (UX-A-015), a header row with a
// 15px title, the close button and a divider, the list padded 8px 20px 16px, and the
// export's labels. The Mac note stays, for assistive technology only.
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "./kbd";

/** Each key as shown, and as read where the symbol alone would not say it. */
type Key = { show: string; say?: string };

const SHORTCUTS: { what: string; keys: Key[] }[] = [
  { what: "Search and commands", keys: [{ show: "Ctrl" }, { show: "K" }] },
  { what: "Collapse or expand sidebar", keys: [{ show: "Ctrl" }, { show: "B" }] },
  { what: "Switch light or dark theme", keys: [{ show: "Ctrl" }, { show: "⇧", say: "Shift" }, { show: "L" }] },
  { what: "Keyboard shortcuts", keys: [{ show: "Ctrl" }, { show: "/" }] },
  { what: "Move through results", keys: [{ show: "↑", say: "Up arrow" }, { show: "↓", say: "Down arrow" }] },
  { what: "Open selected", keys: [{ show: "↵", say: "Enter" }] },
  { what: "Close dialog, menu or drawer", keys: [{ show: "Esc" }] },
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent glass className="max-w-[420px] gap-0 rounded-[14px] p-0 text-[13px] shadow-ac-pop [&>button:last-child]:top-[13px]">
        <div className="flex items-center border-b border-ac-border py-3.5 pr-14 pl-5">
          <DialogTitle className="flex-1 pr-0 text-[15px] leading-[22px]">Keyboard shortcuts</DialogTitle>
        </div>
        <DialogDescription className="sr-only">On a Mac, use Cmd in place of Ctrl.</DialogDescription>
        <dl className="m-0 px-5 pt-2 pb-4">
          {SHORTCUTS.map((s, i) => (
            <div
              key={s.what}
              className={`flex items-center justify-between gap-4 py-[9px] ${i < SHORTCUTS.length - 1 ? "border-b border-ac-border" : ""}`}
            >
              <dt className="text-ac-fg">{s.what}</dt>
              <dd className="m-0 inline-flex gap-1" aria-label={s.keys.map((k) => k.say ?? k.show).join(" ")}>
                {s.keys.map((k) => (
                  <Kbd key={k.show}>{k.show}</Kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
