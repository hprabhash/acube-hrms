"use client";
// Settings as the design's `st-wrap` (UX-B-035; Settings.dc.html L830-832, L1088-1167): the
// "Sections" library on the left, grouped and searchable, and the open section beside it. Each
// section is one of the existing settings pages, so an item is a link and the open one is the
// current page. Shown to the people the section tabs were shown to; others get the content alone.
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { TAB_ICONS } from "@/components/app/tab-icons";
import { cardClass } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from "./settings-tabs";

export function SettingsWrap({ current, children }: { /** The open section's id; null shows no library. */ current: string | null; children: ReactNode }) {
  if (current === null) return <>{children}</>;
  return (
    <div className="flex items-start gap-5 max-[900px]:flex-col">
      <SettingsLibrary current={current} />
      <div className="grid min-w-0 flex-1 gap-5 max-[900px]:w-full">{children}</div>
    </div>
  );
}

function SettingsLibrary({ current }: { current: string }) {
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const q = query.trim().toLowerCase();
  const groups = SETTINGS_GROUPS.map((g) => ({
    ...g,
    items: SETTINGS_SECTIONS.filter((s) => s.group === g.label && (!q || `${s.label} ${s.description} ${s.find}`.toLowerCase().includes(q))),
  })).filter((g) => g.items.length > 0);
  return (
    <nav aria-label="Settings sections" className={cn(cardClass, "sticky top-[84px] flex w-[300px] min-w-0 shrink-0 flex-col overflow-hidden rounded-xl max-[900px]:static max-[900px]:w-full")}>
      <div className="flex items-center gap-2.5 border-b border-ac-border px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] leading-5 font-semibold text-ac-fg">Sections</h2>
          <p className="mt-0.5 text-[12.5px] leading-[18px] text-ac-muted">Company-wide settings</p>
        </div>
        <span className="rounded-full border border-ac-border bg-ac-surface-2 px-2 text-[11px] leading-[18px] font-semibold text-ac-fg-2 num">{SETTINGS_SECTIONS.length}</span>
      </div>
      <div className="px-2.5 pt-2.5 pb-0.5">
        <label className="flex h-[34px] items-center gap-2 rounded-[9px] border border-ac-input bg-ac-card px-2.5 text-ac-muted focus-within:ring-[3px] focus-within:ring-ac-ring/50">
          <Search aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="sr-only">Find a setting</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a setting"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ac-fg outline-none"
          />
        </label>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-0.5 px-2 pt-1.5 pb-2">
        {groups.length === 0 && <p className="px-2.5 py-6 text-center text-[12.5px] text-ac-muted">No sections match</p>}
        {groups.map((g) => {
          const open = q !== "" || !closed[g.label];
          const GroupIcon = TAB_ICONS[g.icon];
          return (
            <section key={g.label}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setClosed({ ...closed, [g.label]: open })}
                className="flex h-9 w-full items-center gap-[9px] rounded-lg px-2 text-[12.5px] font-semibold text-ac-fg outline-none transition-colors duration-(--duration-fast) hover:bg-ac-surface-2 focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
              >
                <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-[7px] bg-ac-primary-soft text-ac-primary">
                  <GroupIcon className="size-[13px]" strokeWidth={2} />
                </span>
                <span className="flex-1 text-left">{g.label}</span>
                <span className="min-w-5 rounded-[9px] bg-ac-surface-2 px-1.5 text-center text-[11px] leading-[18px] font-semibold text-ac-muted num">{g.items.length}</span>
                <ChevronRight aria-hidden="true" className={cn("size-[13px] text-ac-muted transition-transform duration-200 motion-reduce:transition-none", open && "rotate-90")} />
              </button>
              {open && (
                <ul className="mt-0.5 mb-1.5 ml-[19px] grid gap-px border-l border-ac-border pl-2.5">
                  {g.items.map((s) => {
                    const on = s.id === current;
                    const Icon = TAB_ICONS[s.icon];
                    return (
                      <li key={s.id} className="relative">
                        {on && <span aria-hidden="true" className="absolute top-2 bottom-2 -left-[11px] w-0.5 rounded-[1px] bg-ac-primary" />}
                        <Link
                          href={s.href}
                          aria-current={on ? "page" : undefined}
                          className={cn(
                            "flex min-w-0 items-center gap-2.5 rounded-lg py-2 pr-1.5 pl-3 outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                            on ? "bg-ac-primary-soft" : "hover:bg-ac-surface-2",
                          )}
                        >
                          <span aria-hidden="true" className={cn("grid size-[26px] shrink-0 place-items-center rounded-[7px]", on ? "bg-ac-card text-ac-primary" : "bg-ac-surface-2 text-ac-fg-2")}>
                            <Icon className="size-3.5" strokeWidth={1.9} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={cn("block truncate text-[13px] text-ac-fg", on ? "font-semibold" : "font-medium")}>{s.label}</span>
                            <span className="mt-px block text-[11.5px] leading-4 break-words text-ac-muted">{s.description}</span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </nav>
  );
}
