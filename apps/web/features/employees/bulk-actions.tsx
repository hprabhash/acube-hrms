"use client";
// The directory's bulk actions (Employees.dc.html L2233-2237; UX-B-013; owner decisions D-79 and
// D-80 (13)): Announce, Assign manager, Move branch, Send document request and Revoke portal
// access, on the selected people (at most 200). Each sends the selection once (Idempotency-Key)
// and then shows who was done and who was skipped, with the reason the API gave. The rules are the
// server's: manager and branch changes are effective-dated positions, access is revoked only for
// people with an exit date, and each person is audited.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { FormDialog, primaryClass, SelectField, TextField } from "@/components/app/kit";
import { TextAreaField } from "@/components/app/form-drawer";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { DOCUMENT_TYPES } from "@/features/files/documents-client";
import {
  bulkAnnounce,
  bulkAssignManager,
  bulkMoveBranch,
  bulkRequestDocument,
  bulkRevokeAccess,
  SKIP_WORDS,
  type BulkResult,
  type RequestableDocumentType,
} from "./employees-client";
import { PersonPicker } from "./person-picker";

export type BulkKind = "announce" | "manager" | "branch" | "document" | "revoke";
export type Selected = { id: string; name: string };

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** The past tense of each action, for the results' title ("Moved 1 of 2"). */
const DONE_WORD: Record<BulkKind, string> = { announce: "Sent to", manager: "Updated", branch: "Moved", document: "Asked", revoke: "Revoked" };

export function BulkActionDialog({
  api,
  kind,
  selected,
  branches,
  onClose,
}: {
  api: ApiClient;
  kind: BulkKind;
  selected: Selected[];
  branches: { value: string; label: string }[] | null;
  /** finished: the action ran (the selection is cleared); changed: someone was done, so the list is read again. */
  onClose: (finished: boolean, changed: boolean) => void;
}) {
  const ids = selected.map((s) => s.id);
  const n = selected.length;
  const [f, setF] = useState({ title: "", body: "", email: false, managerId: "", branchId: "", effectiveFrom: "", documentType: "", note: "" });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof f, string>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  if (result) return <BulkResultDialog kind={kind} result={result} onClose={() => onClose(true, result.done > 0)} />;

  function check(): boolean {
    const e: typeof errors = {};
    if (kind === "announce") {
      if (!f.title.trim()) e.title = "Give the announcement a title.";
      if (!f.body.trim()) e.body = "Write the message.";
    }
    if (kind === "manager" && !f.managerId) e.managerId = "Choose the new manager.";
    if (kind === "branch" && !f.branchId) e.branchId = "Choose a branch.";
    if ((kind === "manager" || kind === "branch") && !f.effectiveFrom) e.effectiveFrom = "Enter the date it takes effect.";
    if (kind === "document" && !f.documentType) e.documentType = "Choose the document.";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit() {
    if (!check()) return;
    setBusy(true);
    setProblem(null);
    let r: Result<BulkResult>;
    switch (kind) {
      case "announce":
        r = await bulkAnnounce(api, { employeeIds: ids, title: f.title.trim(), body: f.body.trim(), emailRequested: f.email });
        break;
      case "manager":
        r = await bulkAssignManager(api, { employeeIds: ids, managerId: f.managerId, effectiveFrom: f.effectiveFrom });
        break;
      case "branch":
        r = await bulkMoveBranch(api, { employeeIds: ids, branchId: f.branchId, effectiveFrom: f.effectiveFrom });
        break;
      case "document":
        r = await bulkRequestDocument(api, {
          employeeIds: ids,
          documentType: f.documentType as RequestableDocumentType,
          ...(f.note.trim() ? { note: f.note.trim() } : {}),
        });
        break;
      default:
        r = await bulkRevokeAccess(api, ids);
    }
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return setResult(r.data);
    if (r.kind === "invalid") {
      const next: typeof errors = {};
      const field: Record<string, [keyof typeof f, string]> = {
        "/title": ["title", "Give a title of 1 to 120 characters."],
        "/body": ["body", "Write a message of 1 to 5000 characters."],
        "/managerId": ["managerId", "Choose a manager who has not left the company."],
        "/branchId": ["branchId", "Choose an active branch you manage records for."],
        "/effectiveFrom": ["effectiveFrom", "Enter a valid date."],
        "/documentType": ["documentType", "Choose a document type."],
        "/note": ["note", "Keep the note to 300 characters."],
      };
      for (const ptr of Object.keys(r.fields)) if (field[ptr]) next[field[ptr][0]] = field[ptr][1];
      setErrors(next);
      if (!Object.keys(next).length) setProblem(failMessage(r));
      return;
    }
    setProblem(r.kind === "forbidden" ? "You can't take this action. Ask an administrator for access." : failMessage(r));
  }

  const common = { open: true, onOpenChange: (o: boolean) => !o && onClose(false, false), busy, problem, onSubmit: () => void submit() };
  switch (kind) {
    case "announce":
      return (
        <FormDialog {...common} title={`Announce to ${people(n)}`} description="Published now to the selected people only, in their feed and as a notification." submitLabel={`Send to ${people(n)}`}>
          <TextField label="Title" value={f.title} maxLength={120} onChange={set("title")} error={errors.title} />
          <TextAreaField label="Message" value={f.body} maxLength={5000} rows={5} onChange={(v) => setF((x) => ({ ...x, body: v }))} error={errors.body} />
          <label className="flex items-center gap-2 text-[13px] text-ac-fg">
            <input type="checkbox" className="size-4 accent-(--ac-primary)" checked={f.email} onChange={(e) => setF((x) => ({ ...x, email: e.target.checked }))} />
            Email it too
          </label>
        </FormDialog>
      );
    case "manager":
      return (
        <FormDialog {...common} title={`Assign a manager to ${people(n)}`} description="Each person gets a new position from the date, with the same branch, department and designation." submitLabel={`Update ${people(n)}`}>
          <PersonPicker
            api={api}
            label="New manager"
            findLabel="Find a manager"
            value={f.managerId}
            onChange={(id) => setF((x) => ({ ...x, managerId: id }))}
            error={errors.managerId}
            accept={(p) => p.status !== "exited"}
          />
          <TextField label="Starts on" type="date" value={f.effectiveFrom} onChange={set("effectiveFrom")} error={errors.effectiveFrom} />
        </FormDialog>
      );
    case "branch":
      return (
        <FormDialog {...common} title={`Move ${people(n)} to a branch`} description="Each person gets a new position from the date in the branch, keeping their department, designation and manager." submitLabel={`Move ${people(n)}`}>
          {branches ? (
            <SelectField label="Branch" value={f.branchId} onChange={set("branchId")} error={errors.branchId} options={[{ value: "", label: "Choose" }, ...branches]} />
          ) : (
            <p className="text-[13px] text-ac-muted">Choosing a branch needs access to the organisation structure.</p>
          )}
          <TextField label="Starts on" type="date" value={f.effectiveFrom} onChange={set("effectiveFrom")} error={errors.effectiveFrom} />
        </FormDialog>
      );
    case "document":
      return (
        <FormDialog {...common} title={`Ask ${people(n)} for a document`} description="Each person is notified and sees the request on their Documents page until they add one of that type." submitLabel="Send request">
          <SelectField label="Document" value={f.documentType} onChange={set("documentType")} error={errors.documentType} options={[{ value: "", label: "Choose" }, ...DOCUMENT_TYPES]} />
          <TextField label="Note (optional)" value={f.note} maxLength={300} onChange={set("note")} error={errors.note} />
        </FormDialog>
      );
    default:
      return (
        <FormDialog {...common} tone="danger" title={`Revoke portal access for ${people(n)}`} submitLabel="Revoke access">
          <p className="text-[13px] text-ac-fg">
            Only people with an exit date lose access: their sign-in is disabled and every session ends. Others are skipped. Start an exit first for anyone else.
          </p>
        </FormDialog>
      );
  }
}

/** Who was done and who was skipped, with the reason. */
function BulkResultDialog({ kind, result, onClose }: { kind: BulkKind; result: BulkResult; onClose: () => void }) {
  const total = result.done + result.skipped;
  const skipped = result.results.filter((r) => r.outcome === "skipped");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle>{`${DONE_WORD[kind]} ${result.done} of ${total}`}</DialogTitle>
        <DialogDescription>
          {skipped.length === 0 ? "Done for everyone selected. Each person's change is recorded in the audit log." : `${people(skipped.length)} skipped. Each person is recorded in the audit log.`}
        </DialogDescription>
        {skipped.length > 0 && (
          <ul aria-label="Skipped" className="grid max-h-72 gap-2 overflow-y-auto">
            {skipped.map((r) => (
              <li key={r.employeeId} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 rounded-lg border border-ac-border px-3 py-2 text-[13px]">
                <span className="font-medium [overflow-wrap:anywhere] text-ac-fg">{r.name ?? "Someone outside your access"}</span>
                <span className="text-ac-muted">{r.reason ? SKIP_WORDS[r.reason] : ""}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end">
          <button type="button" className={primaryClass} onClick={onClose}>
            Done
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
