"use client";
// The kit's Sort menu and table toolbar (Main.dc.html .ac-tbar; UX-D-036, UX-B-009). SortMenu picks
// one field and a direction; the screen owns the value and the sorting. TableToolbar lays out a
// table's tools (search, Filter, Sort) on the left and its segment or count on the right.
import type { ReactNode } from "react";
import { ArrowDownUp } from "lucide-react";
import { buttonClass } from "@/components/app/kit";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type SortValue = { by: string; dir: "asc" | "desc" };

export function SortMenu({ options, value, onChange }: { options: { value: string; label: string }[]; value: SortValue; onChange: (v: SortValue) => void }) {
  const current = options.find((o) => o.value === value.by)?.label ?? value.by;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={buttonClass} aria-label={`Sort: ${current}, ${value.dir === "asc" ? "ascending" : "descending"}`}>
        <ArrowDownUp aria-hidden="true" className="size-4" />
        Sort
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[200px]">
        <DropdownMenuLabel className="text-[12px] font-medium text-ac-muted">Sort by</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value.by} onValueChange={(by) => onChange({ ...value, by })}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value}>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={value.dir} onValueChange={(dir) => onChange({ ...value, dir: dir as SortValue["dir"] })}>
          <DropdownMenuRadioItem value="asc">Ascending</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="desc">Descending</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TableToolbar({ label, tools, end }: { label: string; tools: ReactNode; end?: ReactNode }) {
  return (
    <div role="toolbar" aria-label={label} className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">{tools}</div>
      {end && <div className="flex flex-wrap items-center gap-2">{end}</div>}
    </div>
  );
}

/** A sort key's value for a row: text compares by the reader's collation, numbers by size; a blank
 * (null or undefined) sorts after every value in either direction. */
export type SortKey<T> = (row: T) => string | number | null | undefined;

/** Sorts rows already loaded by the field picked (UX-D-036): a copy, stable, so equal rows keep the
 * order the API gave them. An unknown field leaves the order as it is. */
export function sortRows<T>(rows: readonly T[], value: SortValue, keys: Record<string, SortKey<T>>): T[] {
  const key = keys[value.by];
  if (!key) return [...rows];
  const sign = value.dir === "desc" ? -1 : 1;
  return rows
    .map((row, i) => ({ row, i, k: key(row) }))
    .sort((a, b) => {
      const blankA = a.k === null || a.k === undefined || a.k === "";
      const blankB = b.k === null || b.k === undefined || b.k === "";
      if (blankA || blankB) return blankA === blankB ? a.i - b.i : blankA ? 1 : -1;
      const c = typeof a.k === "number" && typeof b.k === "number" ? a.k - b.k : String(a.k).localeCompare(String(b.k), "en-IN", { numeric: true, sensitivity: "base" });
      return c !== 0 ? sign * c : a.i - b.i;
    })
    .map((x) => x.row);
}
