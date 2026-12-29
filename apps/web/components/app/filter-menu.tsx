"use client";
// The kit's filter popover (Main.dc.html .ac-filter; UX-B-009, UX-E-202, UX-D-036): a Filter button
// that opens a menu of fields, each with its icon and a submenu of values with their counts.
// Several values of a field can be picked; the button says how many filters apply; Clear removes
// them all. The screen owns the value and the filtering.
import { ListFilter, type LucideIcon } from "lucide-react";
import { buttonClass, TabCount } from "@/components/app/kit";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type FilterOption = { value: string; label: string; count?: number };
export type FilterField = { id: string; label: string; icon?: LucideIcon; options: FilterOption[] };
export type FilterValue = Record<string, string[]>;

export function FilterMenu({ fields, value, onChange }: { fields: FilterField[]; value: FilterValue; onChange: (v: FilterValue) => void }) {
  const applied = Object.values(value).reduce((n, v) => n + v.length, 0);
  function toggle(field: string, option: string, on: boolean) {
    const now = value[field] ?? [];
    const next = on ? [...now, option] : now.filter((v) => v !== option);
    const out = { ...value, [field]: next };
    if (next.length === 0) delete out[field];
    onChange(out);
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={buttonClass} aria-label={applied ? `Filter, ${applied} applied` : "Filter"}>
        <ListFilter aria-hidden="true" className="size-[15px]" />
        Filter
        {applied > 0 && <TabCount n={applied} />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[220px]">
        {fields.map((f) => {
          const Icon = f.icon;
          const picked = value[f.id]?.length ?? 0;
          return (
            <DropdownMenuSub key={f.id}>
              <DropdownMenuSubTrigger className="gap-2">
                {Icon && <Icon aria-hidden="true" className="size-4 text-ac-muted" />}
                <span className="flex-1">{f.label}</span>
                {picked > 0 && <TabCount n={picked} />}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="min-w-[200px]">
                {f.options.map((o) => (
                  <DropdownMenuCheckboxItem
                    key={o.value}
                    checked={value[f.id]?.includes(o.value) ?? false}
                    onCheckedChange={(on) => toggle(f.id, o.value, on === true)}
                    onSelect={(e) => e.preventDefault()}
                  >
                    <span className="flex-1">{o.label}</span>
                    {o.count !== undefined && <span className="text-[12px] text-ac-muted num">{o.count}</span>}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          );
        })}
        {applied > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onChange({})}>Clear filters</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
