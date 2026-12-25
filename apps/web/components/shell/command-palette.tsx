"use client";
// The search palette of the 2026-12-12 design export (Main.dc.html "Search and
// commands", Ctrl K; IMP-075): the user's pages and actions, and people from the
// directory for users who may see it. Everything listed comes from the user's
// permission-filtered menu or from the API, which checks every call. A combobox
// with a grouped listbox (WAI-ARIA APG): arrows move, Enter opens, Escape closes.
// Groups follow the export's order: Pages, Actions, People.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, Search } from "lucide-react";
import { createApiClient } from "@acube/api-client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { listEmployees } from "@/features/employees/employees-client";
import { paletteItems, type PaletteGroup, type PaletteItem } from "@/features/shell/header-logic";
import type { MenuSection } from "@/features/shell/navigation";
import { NavIcon } from "./icons";
import { UserAvatar } from "./account-menu";
import { Kbd } from "./kbd";

export function paletteLabel(canSearchPeople: boolean) {
  return canSearchPeople ? "Search people, pages and actions" : "Search pages and actions";
}

interface Row extends PaletteItem {
  person?: { name: string; sub: string };
}

const GROUPS: PaletteGroup[] = ["Pages", "Actions", "People"];
const NOBODY: { q: string; rows: Row[] } = { q: "", rows: [] };

/** People matching the query; `pending` until the answer for this exact query is in. */
function usePeople(query: string, enabled: boolean, csrfToken: string) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  const [found, setFound] = useState<{ q: string; rows: Row[] }>(NOBODY);
  const q = query.trim();
  const wanted = enabled && q.length >= 2;
  if (!enabled && found !== NOBODY) setFound(NOBODY); // drop people's names once closed
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    const t = window.setTimeout(async () => {
      let rows: Row[] = [];
      try {
        const r = await listEmployees(api, { q, limit: 5, status: "active" });
        if (r.kind === "ok")
          rows = r.data.data.map((p) => ({
            id: `person-${p.id}`,
            group: "People" as const,
            label: p.displayName,
            hint: p.employeeCode,
            href: `/hr/employees/${p.id}`,
            person: {
              name: p.displayName,
              sub: [p.employeeCode, p.position?.designation.name, p.position?.branch.name].filter(Boolean).join(" · "),
            },
          }));
      } catch {
        // A failed search lists nobody; pages and actions still work.
      }
      if (live) setFound({ q, rows });
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [api, wanted, q]);
  const done = wanted && found.q === q;
  return { rows: done ? found.rows : [], pending: wanted && !done };
}

export function CommandPalette({
  open,
  onOpenChange,
  menu,
  canSearchPeople,
  csrfToken,
  onAction,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  menu: MenuSection[];
  canSearchPeople: boolean;
  csrfToken: string;
  onAction: (id: string) => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const people = usePeople(query, open && canSearchPeople, csrfToken);
  const rows: Row[] = useMemo(() => {
    const base = paletteItems(menu, query);
    return [...base, ...people.rows];
  }, [menu, query, people.rows]);
  const index = Math.min(active, Math.max(rows.length - 1, 0));
  const optionId = (i: number) => `${listId}-opt-${i}`;
  const label = paletteLabel(canSearchPeople);

  useEffect(() => {
    listRef.current?.querySelector(`[id="${listId}-opt-${index}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [listId, index, rows.length]);

  function close() {
    onOpenChange(false);
    setQuery("");
    setActive(0);
  }
  function choose(row: Row | undefined) {
    if (!row) return;
    close();
    if (row.href) router.push(row.href);
    else onAction(row.id);
  }

  const status = rows.length
    ? `${rows.length} ${rows.length === 1 ? "result" : "results"}${people.pending ? ", searching people…" : ""}`
    : people.pending
      ? "Searching…"
      : `No pages or actions match “${query.trim()}”${canSearchPeople ? ", and nobody by that name" : ""}.`;

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      {/* UX-A-014 (Main.dc.html L1241-1262): a 580px shell on --ac-surface-2 with 18px corners; the
          52px input row has no divider; the results are an inset popover card; group headers are
          12px/500 in sentence case; rows are 34px with a bare 16px muted icon and the sub-text
          inline; people get a 20px avatar; the 13px key legend has no top border. */}
      <DialogContent className="top-[12vh] max-h-[min(560px,76vh)] max-w-[580px] translate-y-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-[18px] bg-ac-surface-2 p-0 text-[14px] shadow-ac-pop">
        <DialogTitle className="sr-only">{label}</DialogTitle>
        <DialogDescription className="sr-only">Type to filter. Use the arrow keys to move and Enter to open.</DialogDescription>
        <div className="flex h-[52px] items-center gap-2.5 px-5">
          <Search aria-hidden="true" className="size-4 shrink-0 text-ac-muted" strokeWidth={1.75} />
          <input
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={rows.length ? optionId(index) : undefined}
            aria-autocomplete="list"
            aria-label={label}
            autoComplete="off"
            spellCheck={false}
            placeholder={label}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return; // the IME is still choosing characters
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((index + 1) % Math.max(rows.length, 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((index - 1 + rows.length) % Math.max(rows.length, 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(rows[index]);
              }
            }}
            className="h-full min-w-0 flex-1 bg-transparent pr-8 text-[15px] text-ac-fg outline-none placeholder:text-ac-muted"
          />
        </div>
        <div className="mx-1.5 flex min-h-0 flex-col overflow-hidden rounded-[14px] border border-ac-border bg-ac-popover shadow-[0_1px_2px_var(--ac-scrim)]">
          <div ref={listRef} id={listId} role="listbox" aria-label={label} className={rows.length ? "min-h-0 overflow-y-auto px-2 pt-1.5 pb-2" : ""}>
            {GROUPS.map((group, g) => {
              const inGroup = rows.map((row, i) => ({ row, i })).filter((x) => x.row.group === group);
              if (!inGroup.length) return null;
              const first = rows.findIndex((r) => r.group === group) === 0;
              return (
                <div key={group} role="group" aria-labelledby={`${listId}-g${g}`}>
                  <div
                    id={`${listId}-g${g}`}
                    data-palette-group=""
                    className={`px-2 pb-1.5 text-[12px] font-medium text-ac-muted ${first ? "pt-1.5" : "mt-1.5 border-t border-ac-border pt-2.5"}`}
                  >
                    {group}
                  </div>
                  {inGroup.map(({ row, i }) => {
                    const on = i === index;
                    const sub = row.person ? row.person.sub : row.hint;
                    return (
                      <div
                        key={row.id}
                        id={optionId(i)}
                        role="option"
                        aria-selected={on}
                        onMouseMove={() => setActive(i)}
                        onClick={() => choose(row)}
                        className={`flex h-[34px] cursor-pointer items-center gap-2.5 rounded-lg px-2 text-ac-fg ${on ? "bg-ac-hover" : ""}`}
                      >
                        {row.person ? (
                          <UserAvatar name={row.person.name} className="size-5 text-[8px]" />
                        ) : (
                          <span aria-hidden="true" className="grid shrink-0 text-ac-muted">
                            {row.icon ? <NavIcon name={row.icon} size={16} /> : <CornerDownLeft className="size-4" strokeWidth={1.75} />}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate font-medium">
                          {row.label}
                          {sub && <span className="font-normal text-ac-muted">{`  ${sub}`}</span>}
                        </span>
                        {row.keys && (
                          <span aria-hidden="true" className="hidden items-center gap-1 text-[12px] text-ac-muted sm:inline-flex">
                            {row.keys.map((k) => (
                              <kbd key={k} className="min-w-3.5 px-0.5 text-center font-sans font-medium">
                                {k}
                              </kbd>
                            ))}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <p role="status" className={rows.length ? "sr-only" : "px-4 py-9 text-center text-[13px] text-ac-muted"}>
            {status}
          </p>
        </div>
        <div aria-hidden="true" className="flex items-center gap-3.5 px-5 py-2.5 text-[13px] text-ac-muted max-sm:hidden">
          <span className="inline-flex items-center gap-2"><span className="inline-flex gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd></span>Navigate</span>
          <span className="inline-flex items-center gap-2"><Kbd>↵</Kbd>Open</span>
          <span className="ml-auto inline-flex items-center gap-2"><Kbd>Esc</Kbd>Close</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
