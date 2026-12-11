"use client";
// The audit log (15-03; AUD-001): every recorded change in the company, newest first,
// filtered by action, record type and business-day range, with an event's details. It needs
// audit.view for all branches (IMP-065). Records are append-only; export waits (KL-90).
import { useState, type FormEvent } from "react";
import { Lock } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, TextField, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { listAuditEvents, nextDay, zonedMidnight, type AuditEvent, type AuditQuery } from "./activity-client";

const ACTION_RE = /^[a-z][a-z_]*(\.[a-z][a-z_]*)+$/;
const ENTITY_RE = /^[a-z][a-z_]{1,49}$/;

type Filters = { action: string; entityType: string; from: string; to: string };
const NONE: Filters = { action: "", entityType: "", from: "", to: "" };

function stamp(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone }).format(
    new Date(iso),
  );
}

function actorName(e: AuditEvent) {
  return e.actor.user?.displayName ?? (e.actor.type === "platform" ? "Platform" : "System");
}

function detailText(v: unknown): string {
  if (Array.isArray(v)) return v.map(detailText).join(", ");
  if (v && typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function AuditLog({ api, timeZone }: { api: ApiClient; timeZone: string }) {
  const [draft, setDraft] = useState<Filters>(NONE);
  const [applied, setApplied] = useState<Filters>(NONE);
  const [errors, setErrors] = useState<Partial<Record<keyof Filters, string>>>({});
  const [more, setMore] = useState<{ key: Filters; items: AuditEvent[]; cursor: string | null } | null>(null);
  const [open, setOpen] = useState<AuditEvent | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const query = (f: Filters): AuditQuery => ({
    ...(f.action ? { action: f.action } : {}),
    ...(f.entityType ? { entityType: f.entityType } : {}),
    ...(f.from ? { from: zonedMidnight(f.from, timeZone).toISOString() } : {}),
    ...(f.to ? { to: zonedMidnight(nextDay(f.to), timeZone).toISOString() } : {}),
  });
  const [state, reload] = useLoad(() => listAuditEvents(api, query(applied)), [api, applied, timeZone]);
  const filtered = applied !== NONE;

  function apply(e: FormEvent) {
    e.preventDefault();
    const f = { action: draft.action.trim(), entityType: draft.entityType.trim(), from: draft.from, to: draft.to };
    const errs: typeof errors = {};
    if (f.action && !ACTION_RE.test(f.action)) errs.action = "Use an action name such as employee.updated.";
    if (f.entityType && !ENTITY_RE.test(f.entityType)) errs.entityType = "Use a record type such as employee.";
    if (f.from && f.to && f.to < f.from) errs.to = "The end is before the start.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setMore(null);
    setApplied(f.action || f.entityType || f.from || f.to ? f : NONE);
  }
  function clear() {
    setDraft(NONE);
    setErrors({});
    setMore(null);
    setApplied(NONE);
  }
  async function loadMore(cursor: string) {
    const r = await listAuditEvents(api, { ...query(applied), cursor });
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(failMessage(r));
    setMore((m) => ({ key: applied, items: [...(m?.key === applied ? m.items : []), ...r.data.data], cursor: r.data.nextCursor }));
  }

  const extra = more?.key === applied ? more : null;
  const items = state.kind === "ok" ? [...state.data.data, ...(extra?.items ?? [])] : [];
  const cursor = state.kind === "ok" ? (extra ? extra.cursor : state.data.nextCursor) : null;
  const set = (k: keyof Filters) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  return (
    <div className="grid gap-4">
      <form noValidate onSubmit={apply} aria-label="Filter audit events" className={cn(cardClass, "grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto_auto] lg:items-end")}>
        <TextField label="Action" placeholder="employee.updated" value={draft.action} onChange={set("action")} error={errors.action} />
        <TextField label="Record type" placeholder="employee" value={draft.entityType} onChange={set("entityType")} error={errors.entityType} />
        <TextField label="From" type="date" value={draft.from} onChange={set("from")} />
        <TextField label="To" type="date" value={draft.to} onChange={set("to")} error={errors.to} />
        <div className="flex gap-2">
          <button type="submit" className={primaryClass}>
            Apply
          </button>
          {filtered && !(state.kind === "ok" && items.length === 0) && (
            <button type="button" className={buttonClass} onClick={clear}>
              Clear filters
            </button>
          )}
        </div>
      </form>
      {problem && (
        <p role="alert" className="text-[13px] text-ac-error">
          {problem}
        </p>
      )}
      {state.kind === "loading" ? (
        <LoadingRows label="Loading audit events" />
      ) : state.kind === "forbidden" ? (
        <ErrorState message="The audit log needs access for all branches. Ask your organisation administrator if you need it." />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : items.length === 0 ? (
        filtered ? (
          <EmptyState
            title="No events match these filters"
            action={
              <button type="button" className={buttonClass} onClick={clear}>
                Clear filters
              </button>
            }
          />
        ) : (
          <EmptyState title="No audit events yet">Changes to people, access and settings are recorded here.</EmptyState>
        )
      ) : (
        <section className={cn(cardClass, "overflow-hidden")} aria-label="Audit events list">
          <ScrollRegion label="Audit events, scrollable">
            <table aria-label="Audit events" className="w-full min-w-[760px] text-[13px]">
              <thead className="bg-ac-muted-bg">
                <tr>
                  {["Time", "Actor", "Action", "Record", "Request ID"].map((h) => (
                    <th key={h} scope="col" className={thClass}>
                      {h}
                    </th>
                  ))}
                  <th scope="col" className={thClass}>
                    <span className="sr-only">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ac-border">
                {items.map((e) => (
                  <tr key={e.id}>
                    <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>
                      <time dateTime={e.occurredAt}>{stamp(e.occurredAt, timeZone)}</time>
                    </td>
                    <td className={tdClass}>
                      <span className="block font-medium break-words text-ac-fg">{actorName(e)}</span>
                      <span className="text-[12px] text-ac-muted">{e.actor.type === "user" ? "User" : e.actor.type === "platform" ? "Platform" : "Database"}</span>
                    </td>
                    <td className={cn(tdClass, "font-mono text-[12px] break-all text-ac-fg")}>{e.action}</td>
                    <td className={cn(tdClass, "text-ac-fg-2")}>{e.entityType}</td>
                    <td className={cn(tdClass, "font-mono text-[12px] break-all text-ac-fg-2")}>{e.requestId ?? "—"}</td>
                    <td className={cn(tdClass, "text-right")}>
                      <button type="button" className={buttonClass} aria-label={`Details of ${e.action}`} onClick={() => setOpen(e)}>
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ac-border px-4 py-3 text-[12px] text-ac-muted">
            {cursor ? (
              <button type="button" className={buttonClass} onClick={() => void loadMore(cursor)}>
                Show more
              </button>
            ) : (
              <span>
                Showing {items.length} event{items.length === 1 ? "" : "s"}
              </span>
            )}
            <span>Audit records can&apos;t be edited or deleted.</span>
          </div>
        </section>
      )}
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        {open && (
          <DialogContent>
            <DialogTitle className="font-mono">{open.action}</DialogTitle>
            <DialogDescription>{stamp(open.occurredAt, timeZone)} · database time</DialogDescription>
            <dl className="grid grid-cols-[minmax(0,140px)_1fr] gap-x-4 gap-y-2 text-[13px]">
              <dt className="text-ac-muted">Actor</dt>
              <dd className="break-words text-ac-fg">
                {actorName(open)} ({open.actor.type})
              </dd>
              <dt className="text-ac-muted">Record</dt>
              <dd className="font-mono text-[12px] break-all text-ac-fg">
                {open.entityType}
                {open.entityId ? ` · ${open.entityId}` : ""}
              </dd>
              <dt className="text-ac-muted">Request ID</dt>
              <dd className="font-mono text-[12px] break-all text-ac-fg">{open.requestId ?? "—"}</dd>
              {Object.entries(open.details).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-ac-muted">{k}</dt>
                  <dd className="break-words text-ac-fg">{detailText(v)}</dd>
                </div>
              ))}
            </dl>
            <p className="flex items-start gap-2 rounded-lg bg-ac-primary-soft px-3 py-2 text-[12px] text-ac-fg">
              <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              Tokens, passwords, codes and full account numbers never appear in audit details.
            </p>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
