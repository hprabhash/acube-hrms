"use client";
// Organisation › Master data (IMP-145, ORG-006; Organisation.dc.html L1402-1520). A side list of the
// lists by group with search, and the chosen list's card: an editable list's values (add, rename,
// hide and show; never deleted), its suggested values, a fixed list's values read-only with the
// reason, or the help desk routing read-only (handlers are changed in Roles). Writes need
// organization.structure.manage for all branches; the API refuses anyone else.
import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, Info, Lock, Pencil, Plus, Search, Sparkles } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, FormDialog, LoadingRows, TextField, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { Switch } from "@/components/ui/switch";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ROUTING, groupLists, usedByText, validateLabel } from "./masterdata-logic";
import { HeaderAction } from "./header-slot";
import {
  addMasterValue,
  addSuggestedValues,
  getMasterValue,
  listMasterLists,
  listMasterValues,
  updateMasterValue,
  type ListKey,
  type MasterLists,
  type MasterValue,
  type MasterValues,
} from "./org-client";
import { plainSource } from "@/lib/plain-source";

export function MasterDataPanel({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [lists, reloadLists] = useLoad(() => listMasterLists(api), [api]);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [said, setSaid] = useState("");
  if (lists.kind === "loading") return <LoadingRows label="Loading master data" />;
  if (lists.kind !== "ok") return <ErrorState message={failMessage(lists)} onRetry={reloadLists} />;
  const data = lists.data;
  const current = picked ?? data.data[0]?.key ?? ROUTING;
  const groups = groupLists(data.data, query, data.routing.length);
  const list = data.data.find((l) => l.key === current);
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-5">
      <nav aria-label="Master data" className={cn(cardClass, "flex min-w-0 flex-[1_1_300px] flex-col overflow-hidden md:max-w-[340px]")}>
        <div className="flex items-center gap-2.5 border-b border-ac-border px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] leading-5 font-semibold text-ac-fg">Master data</h2>
            <p className="mt-0.5 text-[12.5px] text-ac-muted">Values used in forms</p>
          </div>
          <span className="rounded-full border border-ac-border bg-ac-surface-2 px-2 text-[11px] leading-[18px] font-semibold text-ac-fg-2">{data.data.length + 1}</span>
        </div>
        <div className="px-2.5 pt-2.5">
          <label className="flex h-[34px] items-center gap-2 rounded-[9px] border border-ac-input bg-ac-card px-2.5 text-ac-muted focus-within:ring-[3px] focus-within:ring-ac-ring/50">
            <Search aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="sr-only">Search lists</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search lists"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-ac-fg outline-none"
            />
          </label>
        </div>
        <div className="grid gap-0.5 px-2 pt-1.5 pb-2">
          {groups.length === 0 && <p className="px-2.5 py-6 text-center text-[12.5px] text-ac-muted">No lists match</p>}
          {groups.map((g) => {
            const open = query.trim() !== "" || !closed[g.group];
            return (
              <section key={g.group}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setClosed({ ...closed, [g.group]: open })}
                  className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-[12.5px] font-semibold text-ac-fg outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                >
                  <span className="flex-1 text-left">{g.group}</span>
                  <span className="rounded-full bg-ac-surface-2 px-1.5 text-[11px] leading-[18px] font-semibold text-ac-muted">{g.items.length}</span>
                  <ChevronRight aria-hidden="true" className={cn("size-3.5 text-ac-muted transition-transform motion-reduce:transition-none", open && "rotate-90")} />
                </button>
                {open && (
                  <ul className="ml-[19px] grid gap-px border-l border-ac-border pl-2.5">
                    {g.items.map((it) => (
                      <li key={it.key}>
                        <button
                          type="button"
                          aria-current={it.key === current ? "true" : undefined}
                          onClick={() => {
                            setPicked(it.key);
                            setSaid("");
                          }}
                          className={cn(
                            "grid w-full min-w-0 rounded-lg px-3 py-2 text-left outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                            it.key === current && "bg-ac-primary-soft",
                          )}
                        >
                          <span className={cn("truncate text-[13px] text-ac-fg", it.key === current ? "font-semibold" : "font-medium")}>{it.name}</span>
                          <span className="truncate text-[11.5px] text-ac-muted">{it.summary}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </nav>
      <section className={cn(cardClass, "min-w-0 flex-[999_1_600px] overflow-hidden")} aria-labelledby="md-title">
        <p role="status" className="sr-only">
          {said}
        </p>
        {current === ROUTING || !list ? (
          <RoutingCard routing={data.routing} />
        ) : (
          <ListCard key={current} api={api} listKey={current as ListKey} canManage={canManage} onSaid={setSaid} said={said} onChanged={reloadLists} />
        )}
      </section>
    </div>
  );
}

function CardHead({ title, sub, stats }: { title: string; sub: string; stats: { v: number; k: string; tone: "ok" | "muted" }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-ac-border px-5 py-4">
      <div className="min-w-0 flex-[1_1_220px]">
        <h2 id="md-title" className="text-[15px] leading-[22px] font-semibold text-ac-fg">
          {title}
        </h2>
        <p className="mt-0.5 text-[12px] text-ac-muted">{sub}</p>
      </div>
      <div className="flex gap-1.5">
        {stats.map((s) => (
          <span
            key={s.k}
            className={cn("rounded-full px-2.5 py-0.5 text-[12px]", s.tone === "ok" ? "bg-ac-success-soft text-ac-success" : "bg-ac-surface-2 text-ac-fg-2")}
          >
            <span className="font-bold tabular-nums">{s.v}</span> {s.k}
          </span>
        ))}
      </div>
    </div>
  );
}

function Foot({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 border-t border-ac-border bg-ac-surface px-5 py-3 text-[12.5px] text-ac-muted">
      <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

function ListCard({
  api,
  listKey,
  canManage,
  said,
  onSaid,
  onChanged,
}: {
  api: ApiClient;
  listKey: ListKey;
  canManage: boolean;
  said: string;
  onSaid: (s: string) => void;
  onChanged: () => void;
}) {
  const [state, reload] = useLoad(() => listMasterValues(api, listKey), [api, listKey]);
  const [values, setValues] = useState<MasterValues | null>(null);
  const [draft, setDraft] = useState("");
  const [draftError, setDraftError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<MasterValue | null>(null);
  const addForm = useRef<HTMLFormElement>(null);
  const shown = values ?? (state.kind === "ok" ? state.data : null);
  const labels = useMemo(() => (shown ? shown.data.map((v) => v.label) : []), [shown]);
  if (!shown) {
    if (state.kind === "loading") return <LoadingRows label="Loading values" />;
    if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  }
  const v = shown!;
  const l = v.list;
  const hidden = v.data.filter((x) => !x.active).length;
  const done = (next: MasterValues, message: string) => {
    setValues(next);
    onSaid(message);
    onChanged();
  };
  const replace = (row: MasterValue) => ({ ...v, data: v.data.map((x) => (x.id === row.id ? row : x)) });

  async function add() {
    const why = validateLabel(draft, labels);
    setDraftError(why);
    if (why) return;
    setBusy(true);
    const r = await addMasterValue(api, listKey, draft.trim());
    setBusy(false);
    if (r.kind === "ok") {
      setDraft("");
      done({ ...v, data: [...v.data, r.data] }, `${r.data.label} added. It can be picked right away.`);
      return;
    }
    setDraftError(r.kind === "invalid" && r.fields.label === "duplicate" ? `${draft.trim()} is already in the list.` : failMessage(r));
  }

  async function flip(row: MasterValue) {
    setBusy(true);
    const r = await updateMasterValue(api, row.id!, row.version!, { active: !row.active });
    setBusy(false);
    if (r.kind === "ok") {
      done(
        replace(r.data),
        r.data.active ? `${r.data.label} is active again. People can pick it.` : `${r.data.label} hidden. Existing records keep it; new ones can't use it.`,
      );
      return;
    }
    onSaid(r.kind === "stale" ? `${row.label} changed meanwhile. The list was reloaded.` : failMessage(r));
    setValues(null);
    reload();
  }

  async function suggest() {
    setBusy(true);
    const r = await addSuggestedValues(api, listKey);
    setBusy(false);
    if (r.kind === "ok") done(r.data, `${l.name}: the suggested values were added.`);
    else onSaid(failMessage(r));
  }

  const stats = l.editable
    ? [{ v: v.data.length - hidden, k: "active", tone: "ok" as const }, ...(hidden ? [{ v: hidden, k: "hidden", tone: "muted" as const }] : [])]
    : [{ v: v.data.length, k: "values", tone: "muted" as const }];
  return (
    <>
      <CardHead title={l.name} sub={l.description} stats={stats} />
      {!l.editable && (
        <p className="flex items-start gap-2 border-b border-ac-border bg-ac-surface px-5 py-3 text-[12.5px] text-ac-fg-2">
          <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-ac-muted" />
          <span>{l.fixedNote}</span>
        </p>
      )}
      {l.editable && canManage && (
        // The page header's action for this tab (Organisation.dc.html L2510; UX-B-025): it moves to the
        // open list's new value field, as the design's does. Only on the Organisation page.
        <HeaderAction>
          <button type="button" className={primaryClass} onClick={() => addForm.current?.querySelector("input")?.focus()}>
            <Plus aria-hidden="true" className="size-4" />
            Add value
          </button>
        </HeaderAction>
      )}
      {l.editable && canManage && (
        <div className="grid gap-1.5 border-b border-ac-border px-5 py-3">
          <form
            ref={addForm}
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && draft.trim()) void add();
            }}
          >
            <TextField
              className="min-w-0 flex-[1_1_220px]"
              label="New value"
              placeholder={`Add to ${l.name.toLowerCase()}…`}
              maxLength={80}
              value={draft}
              error={draftError ?? undefined}
              onChange={(e) => {
                setDraft(e.target.value);
                setDraftError(null);
              }}
            />
            <button type="submit" className={primaryClass} disabled={busy || !draft.trim()}>
              <Plus aria-hidden="true" className="size-4" />
              Add value
            </button>
          </form>
        </div>
      )}
      {l.editable && canManage && v.suggested && v.suggested.missing > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-ac-border px-5 py-3 text-[12.5px] text-ac-muted">
          <Sparkles aria-hidden="true" className="size-4 shrink-0 text-ac-primary" />
          <span className="min-w-0 flex-[1_1_240px]">
            Suggested: {v.suggested.values.join(", ")}. {plainSource(v.suggested.source)}.
          </span>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void suggest()}>
            Add {v.suggested.missing} suggested {v.suggested.missing === 1 ? "value" : "values"}
          </button>
        </div>
      )}
      {v.data.length === 0 ? (
        <div className="p-5">
          <EmptyState title="No values yet">
            {canManage ? "Add the values people pick from, or start from the suggestions." : "No values have been added to this list."}
          </EmptyState>
        </div>
      ) : (
        <table aria-label={`${l.name} values`} className="w-full border-collapse text-left text-[13px]">
          <thead className="max-[719px]:sr-only">
            <tr className="border-b border-ac-border text-[12px] text-ac-muted">
              <th scope="col" className="px-5 py-2.5 font-medium">
                Value
              </th>
              {l.editable ? (
                <>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Used by
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Status
                  </th>
                  {canManage && (
                    <th scope="col" className="px-5 py-2.5">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </>
              ) : (
                <th scope="col" className="px-5 py-2.5 font-medium">
                  Code
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {v.data.map((x) => (
              <tr
                key={x.id ?? x.code}
                className={cn(
                  "border-b border-ac-border last:border-0 max-[719px]:grid max-[719px]:grid-cols-[1fr_auto] max-[719px]:gap-x-3 max-[719px]:gap-y-1 max-[719px]:px-5 max-[719px]:py-3",
                  !x.active && "text-ac-muted",
                )}
              >
                <td className="min-w-0 px-5 py-3 font-medium break-words max-[719px]:col-span-2 max-[719px]:p-0">{x.label}</td>
                {l.editable ? (
                  <>
                    <td className="px-3 py-3 text-right text-[12.5px] text-ac-fg-2 tabular-nums max-[719px]:p-0 max-[719px]:text-left">
                      {usedByText(x.usedBy)}
                    </td>
                    <td className="px-3 py-3 max-[719px]:row-start-3 max-[719px]:p-0">
                      {canManage ? (
                        <span className="inline-flex items-center gap-2">
                          <Switch checked={x.active} disabled={busy} aria-label={`${x.label} active`} onCheckedChange={() => void flip(x)} />
                          <span className={cn("text-[12px]", x.active ? "text-ac-success" : "text-ac-muted")}>{x.active ? "Active" : "Hidden"}</span>
                        </span>
                      ) : (
                        <span className={cn("text-[12px]", x.active ? "text-ac-success" : "text-ac-muted")}>{x.active ? "Active" : "Hidden"}</span>
                      )}
                    </td>
                    {canManage && (
                      <td className="px-5 py-2 text-right max-[719px]:row-start-3 max-[719px]:p-0">
                        <button type="button" className={buttonClass} aria-label={`Rename ${x.label}`} onClick={() => setRenaming(x)}>
                          <Pencil aria-hidden="true" className="size-4" />
                          Rename
                        </button>
                      </td>
                    )}
                  </>
                ) : (
                  <td className="px-5 py-3 font-mono text-[12px] text-ac-fg-2 max-[719px]:col-span-2 max-[719px]:p-0">{x.code}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {l.editable && <Foot>Values are never deleted; hide a value to stop new use.</Foot>}
      {said && (
        <p aria-hidden="true" className="border-t border-ac-border px-5 py-2.5 text-[12.5px] text-ac-fg-2">
          {said}
        </p>
      )}
      <RenameDialog
        api={api}
        row={renaming}
        labels={labels}
        onClose={() => setRenaming(null)}
        onSaved={(row, before) => {
          setRenaming(null);
          done(replace(row), `${before} renamed to ${row.label}. Records keep the value and show the new name.`);
        }}
      />
    </>
  );
}

function RenameDialog({
  api,
  row,
  labels,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  row: MasterValue | null;
  labels: string[];
  onClose: () => void;
  onSaved: (row: MasterValue, before: string) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  if (row && opened !== row.id) {
    setOpened(row.id);
    setText(row.label);
    setVersion(row.version);
    setError(null);
    setProblem(null);
  }
  if (!row && opened !== null) setOpened(null);

  async function save() {
    if (!row) return;
    const why = validateLabel(text, labels, row.label);
    setError(why);
    setProblem(null);
    if (why) return;
    if (text.trim() === row.label) {
      onClose();
      return;
    }
    setBusy(true);
    const r = await updateMasterValue(api, row.id!, version ?? row.version!, { label: text.trim() });
    setBusy(false);
    if (r.kind === "ok") {
      onSaved(r.data, row.label);
      return;
    }
    if (r.kind === "stale") {
      // Fetch the latest version, so a second save renames it rather than failing again (Codex, IMP-145).
      const latest = await getMasterValue(api, row.id!);
      if (latest.kind !== "ok") {
        setProblem("This value changed since you opened it. Close and open it again to see the latest version.");
        return;
      }
      setVersion(latest.data.value.version);
      setProblem(`This value changed since you opened it; it is now "${latest.data.value.label}". Save again to rename it, or cancel.`);
      return;
    }
    if (r.kind === "invalid" && r.fields.label === "duplicate") {
      setError(`${text.trim()} is already in the list.`);
      return;
    }
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open={row !== null}
      onOpenChange={(o) => !o && onClose()}
      title={row ? `Rename ${row.label}` : "Rename"}
      description="Records keep the value and show the new name; the old name stays in the value's history."
      submitLabel="Save"
      busy={busy}
      problem={problem}
      onSubmit={() => void save()}
    >
      <TextField label="Value" maxLength={80} autoComplete="off" value={text} error={error ?? undefined} onChange={(e) => setText(e.target.value)} />
    </FormDialog>
  );
}

function RoutingCard({ routing }: { routing: MasterLists["routing"] }) {
  return (
    <>
      <CardHead title="Help desk routing" sub="Which team gets each kind of ticket" stats={[{ v: routing.length, k: "categories", tone: "muted" }]} />
      <table aria-label="Help desk routing" className="w-full border-collapse text-left text-[13px]">
        <thead className="max-[719px]:sr-only">
          <tr className="border-b border-ac-border text-[12px] text-ac-muted">
            <th scope="col" className="px-5 py-2.5 font-medium">
              Category
            </th>
            <th scope="col" className="px-5 py-2.5 font-medium">
              Handled by
            </th>
          </tr>
        </thead>
        <tbody>
          {routing.map((r) => (
            <tr key={r.queue} className="border-b border-ac-border last:border-0 max-[719px]:grid max-[719px]:gap-1 max-[719px]:px-5 max-[719px]:py-3">
              <th scope="row" className="px-5 py-3 font-semibold text-ac-fg max-[719px]:p-0">
                {r.category}
              </th>
              <td className="px-5 py-3 text-[12.5px] text-ac-fg-2 max-[719px]:p-0">
                {r.handlers.length === 0 ? (
                  <span className="text-ac-muted">No one handles this queue yet</span>
                ) : (
                  r.handlers.map((h, i) => (
                    <span key={h.userId}>
                      {i > 0 && ", "}
                      {h.allBranches ? h.name : `${h.name} (some branches)`}
                    </span>
                  ))
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ac-border bg-ac-surface px-5 py-3 text-[12.5px] text-ac-muted">
        <span className="flex items-start gap-2">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          Handlers are the people whose role lets them handle the queue. Team emails and turn-by-turn assignment are not built.
        </span>
        <Link href="/admin/users" className={buttonClass}>
          Manage in Roles
        </Link>
      </div>
    </>
  );
}
