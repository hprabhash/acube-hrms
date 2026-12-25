"use client";
// Two pieces of the export's table that the kit does not hold yet (MyAssets.dc.html .tblbar chips
// L1108, .tfoot L1366; UX-E-116, UX-E-408): the applied filters as removable chips under the
// toolbar, each with its field's icon, and the table foot, "Showing n of N" with Previous page and
// Next page. The screen owns the filter value and the page.
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { buttonClass, IconTip } from "@/components/app/kit";
import type { FilterField, FilterValue } from "@/components/app/filter-menu";
import { cn } from "@/lib/utils";

/** One chip for each applied value of each field; removing the last one of a field drops the field. */
export function FilterChips({ fields, value, onChange }: { fields: FilterField[]; value: FilterValue; onChange: (v: FilterValue) => void }) {
  const chips = fields.flatMap((f) => (value[f.id] ?? []).map((v) => ({ field: f, option: v, words: f.options.find((o) => o.value === v)?.label ?? v })));
  if (chips.length === 0) return null;
  function remove(field: string, option: string) {
    const left = (value[field] ?? []).filter((v) => v !== option);
    const out = { ...value, [field]: left };
    if (left.length === 0) delete out[field];
    onChange(out);
  }
  return (
    <ul aria-label="Applied filters" className="flex flex-wrap items-center gap-1.5 px-5 pb-3">
      {chips.map(({ field, option, words }) => {
        const Icon = field.icon;
        return (
          <li key={`${field.id}:${option}`} className="inline-flex h-7 items-center gap-1.5 rounded-full border border-ac-border bg-ac-card pr-1 pl-2.5 text-[12px] text-ac-fg-2">
            {Icon && <Icon aria-hidden="true" className="size-3.5 text-ac-muted" />}
            {field.label}: <span className="font-semibold text-ac-fg">{words}</span>
            <IconTip tip="Remove filter">
              <button
                type="button"
                aria-label={`Remove filter ${field.label}: ${words}`}
                onClick={() => remove(field.id, option)}
                className="grid size-5 place-items-center rounded-full text-ac-muted outline-none ac-hit hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </IconTip>
          </li>
        );
      })}
      {chips.length > 1 && (
        <li>
          <button
            type="button"
            onClick={() => onChange({})}
            className="h-7 rounded-[7px] px-2 text-[12px] font-medium text-ac-muted outline-none ac-hit hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
          >
            Clear all
          </button>
        </li>
      )}
    </ul>
  );
}

/** How many rows a page of a table holds (.tfoot). */
export const TABLE_PAGE = 25;

/** The slice of `rows` on page `page` (clamped), with the page it is on and the number of pages. */
export function pageOf<T>(rows: readonly T[], page: number, size = TABLE_PAGE): { rows: T[]; at: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(Math.max(0, page), pages - 1);
  return { rows: rows.slice(at * size, (at + 1) * size), at, pages };
}

/** The table foot (.tfoot): the count on the left, the page buttons on the right when there is more than one page. */
export function TableFoot({ shown, total, at, pages, onPage }: { shown: number; total: number; at: number; pages: number; onPage: (page: number) => void }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-2 border-t border-ac-border px-4 py-2">
      <p className="text-[12px] text-ac-muted tabular-nums">{`Showing ${shown} of ${total}`}</p>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <IconTip tip="Previous page">
            <button type="button" aria-label="Previous page" disabled={at === 0} onClick={() => onPage(at - 1)} className={cn(buttonClass, "h-7 w-7 px-0")}>
              <ChevronLeft aria-hidden="true" className="size-3.5" />
            </button>
          </IconTip>
          <span className="px-1 text-[12px] text-ac-muted tabular-nums">{`${at + 1} / ${pages}`}</span>
          <IconTip tip="Next page">
            <button type="button" aria-label="Next page" disabled={at >= pages - 1} onClick={() => onPage(at + 1)} className={cn(buttonClass, "h-7 w-7 px-0")}>
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </button>
          </IconTip>
        </div>
      )}
    </div>
  );
}

/** The place of a figure whose read has not answered yet: a shimmer of the figure's size, so the
 * tile, pill or segment keeps its shape (UX-E-100, 101, 105, 119). It says nothing by itself. */
export function Pending({ className }: { className?: string }) {
  return <span data-pending="" aria-hidden="true" className={cn("ac-shimmer inline-block rounded align-middle", className)} />;
}

/** A KPI's figure: the number the API sent, a shimmer in its place while the read is on its way,
 * or a dash when there is none to show. Never a number of the screen's own making. */
export function Figure({ value }: { value: number | "loading" | null }) {
  if (value === "loading")
    return (
      <>
        <Pending className="h-[18px] w-10" />
        <span className="sr-only">Loading</span>
      </>
    );
  return value === null ? "—" : value.toLocaleString("en-IN");
}
