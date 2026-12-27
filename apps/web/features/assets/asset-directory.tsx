"use client";
// The asset directory beside a device (Assets.dc.html L1016-1034; UX-E-109): a search, the category
// chips and the devices as rows (icon tile, name, tag and holder, status), the open device marked.
// It reads the same paged list as the inventory (GET /assets, by cursor) with "Show more". Shown from
// 900px; below that the device's page keeps its "All devices" link. The search and the category ride
// on each row's link, so they are still set after opening another device. The chips carry the fleet's
// count of each category from the inventory's summary (D-79), while it is read a placeholder.
import { useEffect, useState } from "react";
import Link from "next/link";
import type { ApiClient } from "@acube/api-client";
import { Search } from "lucide-react";
import { Busy, ErrorState, buttonClass, cardClass, inputClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Skeleton } from "@/components/ui/skeleton";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { useNarrow } from "@/features/timesheets/use-narrow";
import { CategoryIcon } from "./my-assets";
import { ASSET_STATUS_WORDS, CATEGORY_WORDS, listAssets, type Asset, type AssetCategory, type AssetStatus, type AssetSummary } from "./assets-client";
import { Pending } from "./table-parts";

export type DirectoryStart = { q?: string; category?: string };

const CATEGORIES = Object.keys(CATEGORY_WORDS) as AssetCategory[];
// The status as the design's coloured dot and word (L1031).
const STATUS_TEXT: Record<AssetStatus, string> = {
  in_stock: "text-ac-success",
  assigned: "text-ac-info",
  in_repair: "text-ac-warning",
  retired: "text-ac-muted",
};

function hrefOf(id: string, q: string, category: string): string {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  if (category) p.set("category", category);
  const qs = p.toString();
  return `/assets/${id}${qs ? `?${qs}` : ""}`;
}

/** The chips' counts: the summary, on its way, or none (it could not be read). */
type ChipCounts = AssetSummary | "loading" | undefined;

export function AssetDirectory({ api, currentId, start, counts }: { api: ApiClient; currentId: string; start?: DirectoryStart; counts?: ChipCounts }) {
  const narrow = useNarrow();
  if (narrow) return null;
  return <Directory api={api} currentId={currentId} start={start} counts={counts} />;
}

function Directory({ api, currentId, start, counts }: { api: ApiClient; currentId: string; start?: DirectoryStart; counts?: ChipCounts }) {
  const startCategory = CATEGORIES.find((c) => c === start?.category) ?? "";
  const [typed, setTyped] = useState(start?.q ?? "");
  const [q, setQ] = useState((start?.q ?? "").trim());
  const [category, setCategory] = useState<AssetCategory | "">(startCategory);
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(t);
  }, [typed]);
  const query = { ...(category ? { category } : {}), ...(q ? { q } : {}) };
  const qkey = JSON.stringify(query);
  const [state, reload] = useLoad(() => listAssets(api, query), [api, qkey]);
  const [more, setMore] = useState<{ key: string; data: Asset[]; next: string | null; busy: boolean } | null>(null);
  const extra = more?.key === qkey ? more : null;
  const rows = state.kind === "ok" ? [...state.data.data, ...(extra?.data ?? [])] : [];
  const next = extra ? extra.next : state.kind === "ok" ? state.data.nextCursor : null;

  async function showMore() {
    if (!next) return;
    setMore({ key: qkey, data: extra?.data ?? [], next, busy: true });
    const r = await listAssets(api, { ...query, cursor: next });
    if (r.kind === "signed_out") return goToSignIn();
    setMore(r.kind === "ok" ? { key: qkey, data: [...(extra?.data ?? []), ...r.data.data], next: r.data.nextCursor, busy: false } : { key: qkey, data: extra?.data ?? [], next, busy: false });
  }

  return (
    <section aria-label="Asset directory" className={cn(cardClass, "hidden min-w-0 overflow-hidden min-[900px]:block")}>
      <div className="grid gap-2.5 border-b border-ac-border p-3">
        <span className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-[15px] -translate-y-1/2 text-ac-muted" />
          <input
            type="search"
            aria-label="Search assets"
            placeholder="Tag, serial or employee"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className={cn(inputClass, "h-8 bg-ac-surface-2 pl-8 text-[13px]")}
          />
        </span>
        <div role="group" aria-label="Category" className="flex flex-wrap gap-1.5">
          {(["", ...CATEGORIES] as const).map((c) => (
            <button
              key={c || "all"}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={cn(
                "inline-flex h-7 items-center rounded-xs border px-2 text-[12px] font-medium outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                category === c ? "border-ac-primary bg-ac-primary-soft text-ac-primary-soft-fg" : "border-ac-border bg-ac-card text-ac-fg-2 hover:bg-ac-hover",
              )}
            >
              {c ? CATEGORY_WORDS[c] : "All"}
              {counts === "loading" ? (
                <Pending className="ml-1.5 h-3 w-4" />
              ) : counts ? (
                <>
                  {" "}
                  <span className="ml-1 text-[11px] font-normal text-ac-muted tabular-nums">{(c ? counts.byCategory[c] : counts.total).toLocaleString("en-IN")}</span>
                </>
              ) : null}
            </button>
          ))}
        </div>
      </div>
      {state.kind === "loading" ? (
        // The rows' own shape (UX-F-043): a 34px tile and two lines, 59px a row.
        <div role="status" aria-label="Loading devices">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} aria-hidden="true" className="flex items-center gap-3 border-b border-ac-border px-3.5 py-3 last:border-b-0">
              <Skeleton className="size-[34px] shrink-0 rounded-md" />
              <div className="grid min-w-0 flex-1 gap-1.5">
                <Skeleton className="h-3 w-3/5 rounded" />
                <Skeleton className="h-2.5 w-4/5 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : state.kind !== "ok" ? (
        <div className="p-3">
          <ErrorState message={failMessage(state)} onRetry={reload} />
        </div>
      ) : rows.length === 0 ? (
        <p className="px-3.5 py-6 text-center text-[13px] text-ac-muted">{q || category ? "No devices match. Try another search or category." : "No devices yet."}</p>
      ) : (
        <ul aria-label="Devices">
          {rows.map((a) => {
            const on = a.id === currentId;
            return (
              <li key={a.id} className="border-b border-ac-border last:border-b-0">
                <Link
                  href={hrefOf(a.id, q, category)}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 px-3.5 py-3 outline-none transition-colors duration-(--duration-fast) hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset",
                    on && "bg-ac-primary-soft shadow-[inset_3px_0_0_var(--ac-primary)]",
                  )}
                >
                  <span aria-hidden="true" className="grid size-[34px] shrink-0 place-items-center rounded-md border border-ac-border bg-ac-surface-2 text-ac-fg-2">
                    <CategoryIcon category={a.category} className="size-4" />
                  </span>
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate text-[13px] font-semibold text-ac-fg">{a.name}</span>
                    <span className="truncate text-[12px] text-ac-muted">
                      <span className="font-mono">{a.tag}</span> · {a.holder?.displayName ?? "No holder"}
                    </span>
                  </span>
                  <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium whitespace-nowrap", STATUS_TEXT[a.status])}>
                    <span aria-hidden="true" className="size-[7px] rounded-full bg-current" />
                    {ASSET_STATUS_WORDS[a.status]}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {state.kind === "ok" && next && (
        <div className="flex justify-center border-t border-ac-border px-3 py-2.5">
          <button type="button" className={buttonClass} disabled={extra?.busy} onClick={() => void showMore()}>
            <Busy busy={!!extra?.busy} label="Loading more devices">
              Show more
            </Busy>
          </button>
        </div>
      )}
    </section>
  );
}
