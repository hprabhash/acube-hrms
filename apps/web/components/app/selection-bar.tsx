"use client";
// The bulk bar of a list with selected rows (Employees.dc.html L1103-1112 `.selbar`, L325-330;
// UX-B-013): a floating glass toolbar above the page's foot, centred, with the count, "Select all
// N", the first actions as buttons and the rest under More actions, and a way to clear the
// selection. It enters with the app's shared motion (motion.css ac-enter) and never moves the page.
import type { ReactNode } from "react";
import { Ellipsis, X, type LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { primaryHover } from "./kit";

export type SelectionAction = { label: string; icon: LucideIcon; onClick: () => void; primary?: boolean; danger?: boolean };

const barButton =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium whitespace-nowrap text-ac-fg outline-none ac-hit transition-[background-color,color,scale] duration-(--duration-fast) active:scale-[.97] hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50";

export function SelectionBar({
  count,
  noun,
  selectAll,
  actions,
  main = 3,
  onClear,
}: {
  count: number;
  /** What is selected, singular and plural: ["person", "people"]. */
  noun: [string, string];
  /** Offered while fewer than all on screen are selected. */
  selectAll?: { n: number; onClick: () => void };
  actions: SelectionAction[];
  /** How many actions are buttons; the rest go under More actions. */
  main?: number;
  onClear: () => void;
}): ReactNode {
  if (count === 0) return null;
  const words = `${count} ${count === 1 ? noun[0] : noun[1]}`;
  const shown = actions.slice(0, main);
  const rest = actions.slice(main);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[84px] z-[46] flex justify-center px-4">
      <div
        role="toolbar"
        aria-label={`Bulk actions for ${words}`}
        className="pointer-events-auto flex max-w-full animate-in items-center gap-1 overflow-x-auto rounded-[14px] border border-(--ac-glass-border) bg-(--ac-glass) p-1.5 text-[13px] shadow-(--ac-toast-shadow) backdrop-blur-[18px] backdrop-saturate-150 fade-in-0 [--ac-enter-scale:.96] [--ac-enter-y:16px] [--ac-motion:var(--duration-page)]"
      >
        <span className="inline-flex h-8 items-center gap-[7px] pr-2.5 pl-1.5 font-semibold whitespace-nowrap text-ac-fg">
          <span className="num min-w-[22px] rounded-[7px] bg-ac-primary px-1.5 text-center text-[12px] leading-[22px] text-ac-primary-fg">{count}</span>
          <span>selected</span>
        </span>
        {selectAll && selectAll.n > count && (
          <button type="button" className={cn(barButton, "text-ac-link")} onClick={selectAll.onClick}>
            {`Select all ${selectAll.n}`}
          </button>
        )}
        <span aria-hidden="true" className="mx-1 h-5 w-px flex-none bg-ac-border" />
        {shown.map((a) => (
          <button
            key={a.label}
            type="button"
            onClick={a.onClick}
            title={a.label}
            className={cn(barButton, "max-sm:w-8 max-sm:justify-center max-sm:px-0", a.primary && cn("bg-ac-primary font-semibold text-ac-primary-fg", primaryHover), a.danger && "text-ac-error")}
          >
            <a.icon aria-hidden="true" className="size-[15px]" />
            {/* Phones show the icon alone, so every action fits without scrolling; the name stays for assistive tech. */}
            <span className="max-sm:sr-only">{a.label}</span>
          </button>
        ))}
        {rest.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger className={cn(barButton, "w-8 justify-center px-0")} aria-label="More actions">
              <Ellipsis aria-hidden="true" className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="min-w-[220px]">
              {rest.map((a) => (
                <DropdownMenuItem key={a.label} onSelect={a.onClick} className={cn("gap-2", a.danger && "text-ac-error focus:text-ac-error")}>
                  <a.icon aria-hidden="true" className="size-4" />
                  {a.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <button type="button" className={cn(barButton, "w-8 justify-center px-0 text-ac-muted")} aria-label="Clear selection" onClick={onClear}>
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}
