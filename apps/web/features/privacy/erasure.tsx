"use client";
// HR › Data erasure (IMP-186; owner decision 2026-12-16 F7; BR-DATA-001): a former employee's
// non-statutory personal data is erased on request. HR (employees.erasure.manage, all branches)
// previews what goes and what stays, and asks with a reason; another holder approves (it cannot be
// undone) or rejects; the asker may cancel. Statutory records stay. Provisional: the legal adviser
// confirms what is erased and kept.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Eraser } from "lucide-react";
import { EmptyState, ErrorState, FormDialog, LoadingRows, PageHeader, SelectField, StatusPill, TextField, buttonClass, cardClass, dangerClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import {
  CONFLICTS,
  STATUS_LABELS,
  approveErasure,
  askErasure,
  cancelErasure,
  listErasures,
  noteError,
  previewErasure,
  searchFormerEmployees,
  reasonError,
  rejectErasure,
  type ErasureItem,
  type ErasurePerson,
  type ErasurePreview,
  type ErasureRequest,
} from "./privacy-client";

const refusal = (r: Fail) => (r.kind === "conflict" && r.code && CONFLICTS[r.code] ? CONFLICTS[r.code]! : failMessage(r));
const pill = (s: ErasureRequest["status"]) => (s === "approved" ? "approved" : s === "pending" ? "pending" : s === "rejected" ? "rejected" : "draft");

function Items({ items, action, caption }: { items: readonly ErasureItem[]; action: "erase" | "keep"; caption: string }) {
  const rows = items.filter((i) => i.action === action);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <caption className="pb-1 text-left text-[13px] font-semibold text-ac-fg">{caption}</caption>
        <thead className="text-[12px] text-ac-muted">
          <tr>
            <th scope="col" className="py-1.5 pr-3 font-medium">
              Record
            </th>
            <th scope="col" className="py-1.5 pr-3 text-right font-medium">
              Count
            </th>
            <th scope="col" className="py-1.5 font-medium">
              Why
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i.key} className="border-t border-ac-border align-top">
              <td className="py-1.5 pr-3 font-medium">{i.title}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{i.count}</td>
              <td className="py-1.5 text-ac-muted">{i.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AskDialog({ api, people, open, onOpenChange, onAsked }: { api: ApiClient; people: readonly ErasurePerson[]; open: boolean; onOpenChange: (o: boolean) => void; onAsked: () => void }) {
  const [employeeId, setEmployeeId] = useState("");
  const [preview, setPreview] = useState<ErasurePreview | null>(null);
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const [errors, setErrors] = useState<{ employee?: string; reason?: string; sure?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<ErasurePerson[] | null>(null);
  const [findNote, setFindNote] = useState<{ error?: string; status?: string }>({});
  const choices = found ? [...found, ...people.filter((p) => !found.some((f) => f.id === p.id))] : people;

  // Z-42b (KL-174): the list holds the latest 1,000; anyone older is found on the server.
  async function find() {
    const q = query.trim();
    if (q.length < 2) return setFindNote({ error: "Type at least 2 characters." });
    setFindNote({});
    const r = await searchFormerEmployees(api, q);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setFindNote({ error: refusal(r) });
    setFound(r.data.data);
    const n = r.data.data.length;
    setFindNote({ status: n === 0 ? "No former employee matches." : `${n} ${n === 1 ? "match" : "matches"}. Choose ${n === 1 ? "them" : "one"} below.` });
  }

  async function choose(id: string) {
    setEmployeeId(id);
    setPreview(null);
    setProblem(null);
    if (!id) return;
    const r = await previewErasure(api, id);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return setPreview(r.data);
    setProblem(refusal(r));
  }

  async function submit() {
    const e = {
      employee: employeeId ? undefined : "Choose the former employee.",
      reason: reasonError(reason),
      sure: sure ? undefined : "Confirm that you understand the erasure cannot be undone.",
    };
    setErrors(e);
    setProblem(null);
    if (e.employee || e.reason || e.sure) return;
    setBusy(true);
    const r = await askErasure(api, employeeId, reason.trim());
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onAsked();
    if (r.kind === "invalid") return setErrors({ employee: r.fields.employeeId ? "Only a former employee's data is erased." : undefined, reason: r.fields.reason ? "Write 10 to 1,000 characters." : undefined });
    setProblem(refusal(r));
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New erasure request"
      description="Another HR person approves it. Statutory records stay; what goes cannot be restored."
      submitLabel="Ask for approval"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-1.5">
        <div className="flex items-end gap-2">
          <TextField
            className="flex-1"
            label="Find someone not listed"
            hint="The list shows the latest 1,000. Search by employee code or name."
            value={query}
            maxLength={100}
            error={findNote.error}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void find();
              }
            }}
          />
          <button type="button" className={buttonClass} onClick={() => void find()}>
            Find
          </button>
        </div>
        <p role="status" className="text-[13px] text-ac-muted">
          {findNote.status ?? ""}
        </p>
      </div>
      <SelectField
        label="Former employee"
        value={employeeId}
        error={errors.employee}
        options={[{ value: "", label: "Choose…" }, ...choices.map((p) => ({ value: p.id, label: `${p.name} · ${p.employeeCode}${p.exitDate ? ` · left ${p.exitDate}` : ""}` }))]}
        onChange={(e) => void choose(e.target.value)}
      />
      {preview && (
        <div className="grid gap-3" aria-live="polite">
          <Items items={preview.items} action="erase" caption="Erased" />
          <Items items={preview.items} action="keep" caption="Kept" />
        </div>
      )}
      <div className="grid gap-1.5">
        <label htmlFor="erasure-reason" className="text-[13px] text-ac-fg">
          Reason
        </label>
        <textarea
          id="erasure-reason"
          rows={3}
          maxLength={1000}
          value={reason}
          aria-invalid={!!errors.reason}
          aria-describedby={errors.reason ? "erasure-reason-e" : "erasure-reason-h"}
          className="rounded-md border border-ac-border bg-ac-surface px-3 py-2 text-[13px] text-ac-fg"
          onChange={(e) => setReason(e.target.value)}
        />
        {errors.reason ? (
          <p id="erasure-reason-e" className="text-[12px] text-ac-error">
            {errors.reason}
          </p>
        ) : (
          <p id="erasure-reason-h" className="text-[12px] text-ac-muted">
            For example, the former employee asked in writing. Kept with the request for every HR approver to read, not in the audit log: write
            no more personal detail than the reason needs.
          </p>
        )}
      </div>
      <label className="flex items-start gap-2 text-[13px] text-ac-fg">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-ac-primary" checked={sure} onChange={(e) => setSure(e.target.checked)} aria-describedby={errors.sure ? "erasure-sure-e" : undefined} />
        I understand that once approved, the erasure cannot be undone.
      </label>
      {errors.sure && (
        <p id="erasure-sure-e" className="text-[12px] text-ac-error">
          {errors.sure}
        </p>
      )}
    </FormDialog>
  );
}

type Decision = { r: ErasureRequest; kind: "approve" | "reject" };

function DecideDialog({ api, d, onClose, onDone }: { api: ApiClient; d: Decision; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const approve = d.kind === "approve";
  async function submit() {
    const e = noteError(note, !approve);
    setError(e);
    setProblem(null);
    if (e) return;
    setBusy(true);
    const r = approve ? await approveErasure(api, d.r, note) : await rejectErasure(api, d.r, note);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone();
    setProblem(r.kind === "stale" ? "Someone else changed this request. Close and reload." : refusal(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={approve ? `Erase ${d.r.employee.name}'s personal data?` : `Reject the erasure of ${d.r.employee.name}'s data`}
      description={approve ? "This cannot be undone. The records listed as erased are removed now; statutory records stay." : "Nothing is erased. The person who asked sees your note."}
      submitLabel={approve ? "Erase now" : "Reject"}
      tone={approve ? "danger" : undefined}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      {approve && <Items items={d.r.preview} action="erase" caption="Erased" />}
      <TextField
        label={approve ? "Note (optional)" : "Why not"}
        value={note}
        maxLength={1000}
        error={error}
        onChange={(e) => setNote(e.target.value)}
      />
    </FormDialog>
  );
}

function RequestCard({ r, onDecide, onCancel, busy }: { r: ErasureRequest; onDecide: (d: Decision) => void; onCancel: () => void; busy: boolean }) {
  return (
    <li className={cn(cardClass, "grid gap-3 px-5 py-4")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <h3 className="text-[14px] font-semibold text-ac-fg">
            {r.employee.name} <span className="font-normal text-ac-muted">· {r.employee.employeeCode}</span>
          </h3>
          <p className="text-[12px] text-ac-muted">
            Asked by {r.requestedBy} on {dayLabel(r.requestedAt.slice(0, 10))}
            {r.decidedBy ? ` · ${STATUS_LABELS[r.status].toLowerCase()} by ${r.decidedBy} on ${r.decidedAt?.slice(0, 10)}` : ""}
          </p>
        </div>
        <StatusPill status={pill(r.status)} label={STATUS_LABELS[r.status]} />
      </div>
      <p className="text-[13px] text-ac-fg">Reason: {r.reason}</p>
      {r.decisionNote && <p className="text-[13px] text-ac-muted">Note: {r.decisionNote}</p>}
      {r.result && <p className="text-[13px] text-ac-fg">Erased: {r.result.filter((i) => i.count > 0).map((i) => `${i.title.toLowerCase()} ${i.count}`).join(", ") || "nothing was left to erase"}.</p>}
      {r.status === "pending" && (
        <div className="flex flex-wrap gap-2">
          {r.mine ? (
            <>
              <p className="text-[12px] text-ac-muted">Another HR person approves or rejects your request.</p>
              <button type="button" className={buttonClass} disabled={busy} onClick={onCancel}>
                Cancel request
              </button>
            </>
          ) : (
            <>
              <button type="button" className={dangerClass} disabled={busy} onClick={() => onDecide({ r, kind: "approve" })}>
                Approve and erase
              </button>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => onDecide({ r, kind: "reject" })}>
                Reject
              </button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

export function ErasurePage({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => listErasures(api), [api]);
  const [asking, setAsking] = useState(false);
  const [deciding, setDeciding] = useState<Decision | null>(null);
  const [busy, setBusy] = useState(false);
  const header = (
    <PageHeader
      title="Data erasure"
      description="Erase a former employee's personal data on request. Another HR person approves; statutory records stay."
      actions={
        state.kind === "ok" && state.data.formerEmployees.length > 0 ? (
          <button type="button" className={primaryClass} onClick={() => setAsking(true)}>
            <Eraser aria-hidden="true" className="size-4" />
            New erasure request
          </button>
        ) : undefined
      }
    />
  );
  if (state.kind === "loading")
    return (
      <>
        {header}
        <LoadingRows rows={3} label="Loading the erasure requests" />
      </>
    );
  if (state.kind !== "ok")
    return (
      <>
        {header}
        <ErrorState message={failMessage(state)} onRetry={reload} />
      </>
    );
  // Outcomes are toasts (D-68). Erasure cannot be undone, so no toast offers Undo.
  const done = (title: string, description: string) => {
    setAsking(false);
    setDeciding(null);
    toasts.success({ title, description });
    reload();
  };
  async function cancel(r: ErasureRequest) {
    setBusy(true);
    const x = await cancelErasure(api, r);
    setBusy(false);
    if (x.kind === "signed_out") return goToSignIn();
    if (x.kind === "ok") toasts.success({ title: "Request cancelled", description: "The request is cancelled. Nothing was erased." });
    else toasts.error({ title: "Couldn't cancel the request", description: refusal(x) });
    reload();
  }
  return (
    <>
      {header}
      <p className="rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
        Provisional: the legal adviser confirms what is erased and what is kept. Payroll, tax, PF/ESI and settlement records and the audit log are
        never erased.
      </p>
      {state.data.data.length === 0 ? (
        <EmptyState title="No erasure requests">
          {state.data.formerEmployees.length > 0 ? "Ask for one when a former employee requests their data be erased." : "Only former employees' data is erased; there are none yet."}
        </EmptyState>
      ) : (
        <ul className="grid gap-3" aria-label="Erasure requests">
          {state.data.data.map((r) => (
            <RequestCard key={r.id} r={r} busy={busy} onDecide={setDeciding} onCancel={() => void cancel(r)} />
          ))}
        </ul>
      )}
      {asking && (
        <AskDialog
          api={api}
          people={state.data.formerEmployees}
          open={asking}
          onOpenChange={setAsking}
          onAsked={() => done("Erasure requested", "Asked. Another HR person approves or rejects the request.")}
        />
      )}
      {deciding && (
        <DecideDialog
          api={api}
          d={deciding}
          onClose={() => setDeciding(null)}
          onDone={() =>
            deciding.kind === "approve"
              ? done("Data erased", "Erased. The audit log records what was erased, as counts only.")
              : done("Request rejected", "Rejected. Nothing was erased.")
          }
        />
      )}
    </>
  );
}
