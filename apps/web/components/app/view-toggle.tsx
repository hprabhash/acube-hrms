"use client";
// The kit's Table / Card view toggle (Main.dc.html .tview; UX-E-200, UX-E-104): two pressed buttons,
// each with its tooltip, and the choice kept per list in this browser (acube.view.<list>), as the
// design keeps it. Without storage the choice lasts for the visit.
import { useSyncExternalStore } from "react";
import { LayoutGrid, Table as TableIcon } from "lucide-react";
import { IconTip } from "@/components/app/kit";
import { cn } from "@/lib/utils";

export type View = "table" | "cards";
const listeners = new Set<() => void>();
function watch(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}
function read(key: string): View {
  try {
    return window.localStorage.getItem(key) === "cards" ? "cards" : "table";
  } catch {
    return "table";
  }
}
export function writeView(key: string, view: View) {
  try {
    window.localStorage.setItem(key, view);
  } catch {
    // Storage is off: the listeners below carry the choice for this visit.
  }
  listeners.forEach((l) => l());
}

/** The list's view: the table until the browser is read, so the server's page matches the first paint. */
export function useView(key: string): View {
  return useSyncExternalStore(
    watch,
    () => read(key),
    (): View => "table",
  );
}

export function ViewToggle({ storageKey, view }: { storageKey: string; view: View }) {
  return (
    <div role="group" aria-label="View" className="flex gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5">
      {(
        [
          ["table", "Table view", TableIcon],
          ["cards", "Card view", LayoutGrid],
        ] as const
      ).map(([v, words, Icon]) => (
        <IconTip key={v} tip={words}>
          <button
            type="button"
            aria-label={words}
            aria-pressed={view === v}
            onClick={() => writeView(storageKey, v)}
            className={cn(
              "grid h-[26px] w-[30px] place-items-center rounded-[7px] text-ac-muted outline-none ac-hit transition-colors duration-(--duration-fast) hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
              view === v && "bg-ac-card text-ac-fg shadow-(--ac-shadow)",
            )}
          >
            <Icon aria-hidden="true" className="size-[15px]" />
          </button>
        </IconTip>
      ))}
    </div>
  );
}
