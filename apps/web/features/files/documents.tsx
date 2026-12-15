"use client";
// Profile › Documents (IMP-120 points 6 and 7; Profile.dc.html L1171-1374, L2640-2643): one card
// with the "Documents" table (document and sub-line, status, Download) and its "Showing n of N"
// footer. Additions the design lacks, recorded in IMP-120: "Upload document" (the employee's
// own, pending review; a documents manager's, verified), Verify and Reject with a note for
// documents managers, the rejected status with its note, and a "No documents yet" state.
import { useId, useState, type DragEvent } from "react";
import { FileText, Upload, X } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, buttonClass, cardClass, EmptyState, ErrorState, FormDialog, LoadingRows, primaryClass, SelectField, StatusPill } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  attachDocument,
  documentLabel,
  DOCUMENT_TYPES,
  downloadLink,
  listDocuments,
  rejectDocument,
  verifyDocument,
  type DocumentScope,
  type DocumentStatus,
  type DocumentType,
  type EmployeeDocument,
} from "./documents-client";
import { formatSize, UPLOAD_ACCEPT, UPLOAD_HINT, uploadFile, type UploadStage } from "./upload";

const STATUS: Record<DocumentStatus, { pill: string; label: string }> = {
  verified: { pill: "approved", label: "Verified" },
  pending_review: { pill: "pending", label: "Pending review" },
  rejected: { pill: "rejected", label: "Rejected" },
};

function isWebUrl(url: string) {
  try {
    const p = new URL(url, window.location.origin).protocol;
    return p === "https:" || p === "http:";
  } catch {
    return false;
  }
}

function day(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone }).format(new Date(iso));
}

export function DocumentsPanel({
  api,
  scope,
  canUpload,
  timeZone = "Asia/Kolkata",
  openUrl = (url) => window.location.assign(url),
  putFetch,
}: {
  api: ApiClient;
  scope: DocumentScope;
  /** The employee on their own record, or a documents manager. */
  canUpload: boolean;
  timeZone?: string;
  /** Where a download link is opened; the link is served as an attachment. */
  openUrl?: (url: string) => void;
  /** The direct upload's fetch, for tests. */
  putFetch?: typeof fetch;
}) {
  const [state, reload] = useLoad(() => listDocuments(api, scope), [api, scope.kind, scope.kind === "employee" ? scope.employeeId : ""]);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<EmployeeDocument | null>(null);

  function say(ok: string | null, bad: string | null = null) {
    setMessage(ok);
    setProblem(bad);
  }

  async function download(d: EmployeeDocument) {
    say(null);
    setBusy(`download-${d.id}`);
    const r = await downloadLink(api, d.file.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    // Only an http(s) link is followed (Codex, IMP-120): never a javascript: or data: URL.
    if (r.kind === "ok" && isWebUrl(r.data.url)) return openUrl(r.data.url);
    say(null, r.kind === "ok" || r.kind === "not_found" ? "This file can't be downloaded. Refresh the page." : failMessage(r));
  }

  async function verify(d: EmployeeDocument) {
    if (scope.kind !== "employee") return;
    say(null);
    setBusy(`verify-${d.id}`);
    const r = await verifyDocument(api, scope.employeeId, d.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      say(`${documentLabel(d.documentType)} verified.`);
      return reload();
    }
    say(null, reviewProblem(r));
  }

  const upload = canUpload ? (
    <button type="button" className={primaryClass} onClick={() => (say(null), setUploading(true))}>
      <Upload aria-hidden="true" className="size-4" />
      Upload document
    </button>
  ) : null;

  return (
    <section aria-labelledby="docs-h" className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="docs-h" className="text-[16px] font-semibold text-ac-fg">
          Documents
        </h2>
        {state.kind === "ok" && state.data.length > 0 && upload}
      </div>
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          {problem}
        </p>
      )}
      {state.kind === "loading" ? (
        <LoadingRows rows={3} label="Loading documents" />
      ) : state.kind !== "ok" ? (
        state.kind === "signed_out" ? (
          <ErrorState message={failMessage(state)} />
        ) : (
          <ErrorState message={state.kind === "not_found" ? "These documents can't be found, or are outside your branches." : failMessage(state)} onRetry={reload} />
        )
      ) : state.data.length === 0 ? (
        <EmptyState title="No documents yet" action={upload}>
          {canUpload ? `Upload offer letters, IDs and certificates here: ${UPLOAD_HINT}.` : "Documents appear here once they are uploaded."}
        </EmptyState>
      ) : (
        <div className={cn(cardClass, "min-w-0 overflow-hidden")}>
          {/* A wide table's sideways scroll, reachable by keyboard (WCAG 2.1.1). */}
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <div role="region" aria-label="Documents table" tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
            <table aria-label="Documents" className="w-full min-w-[640px] border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-ac-border text-left text-[12px] font-semibold text-ac-muted">
                  <th scope="col" className="px-4 py-2.5">
                    Document
                  </th>
                  <th scope="col" className="w-[140px] px-4 py-2.5">
                    Status
                  </th>
                  <th scope="col" className="w-[220px] px-4 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.data.map((d) => {
                  const label = documentLabel(d.documentType);
                  return (
                    <tr key={d.id} className="border-b border-ac-border last:border-b-0">
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-ac-fg">{label}</p>
                        <p className="text-[12px] break-all text-ac-muted">{`Uploaded ${day(d.createdAt, timeZone)} · ${d.file.originalName} · ${formatSize(d.file.sizeBytes)}`}</p>
                        {d.status === "rejected" && d.reviewNote && <p className="mt-1 text-[12px] text-ac-error">{d.reviewNote}</p>}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <StatusPill status={STATUS[d.status].pill} label={STATUS[d.status].label} />
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap justify-end gap-2">
                          {scope.kind === "employee" && d.actions.includes("verify") && (
                            <button type="button" className={buttonClass} aria-label={`Verify ${label}`} disabled={busy !== null} onClick={() => verify(d)}>
                              <Busy busy={busy === `verify-${d.id}`} label="Verifying…">
                                Verify
                              </Busy>
                            </button>
                          )}
                          {scope.kind === "employee" && d.actions.includes("reject") && (
                            <button type="button" className={buttonClass} aria-label={`Reject ${label}`} disabled={busy !== null} onClick={() => (say(null), setRejecting(d))}>
                              Reject
                            </button>
                          )}
                          <button type="button" className={buttonClass} aria-label={`Download ${label}`} disabled={busy !== null} onClick={() => download(d)}>
                            <Busy busy={busy === `download-${d.id}`} label="Preparing…">
                              Download
                            </Busy>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">{`Showing ${state.data.length} of ${state.data.length}`}</p>
        </div>
      )}
      {uploading && (
        <UploadDialog
          api={api}
          scope={scope}
          putFetch={putFetch}
          onClose={() => setUploading(false)}
          onDone={(d) => {
            setUploading(false);
            const label = documentLabel(d.documentType);
            say(d.status === "verified" ? `${label} uploaded and verified.` : `${label} uploaded. HR will review it.`);
            reload();
          }}
        />
      )}
      {rejecting && scope.kind === "employee" && (
        <RejectDialog
          api={api}
          employeeId={scope.employeeId}
          doc={rejecting}
          onClose={() => setRejecting(null)}
          onDone={() => {
            say(`${documentLabel(rejecting.documentType)} rejected. The employee sees your note.`);
            setRejecting(null);
            reload();
          }}
        />
      )}
    </section>
  );
}

function reviewProblem(r: Exclude<Awaited<ReturnType<typeof verifyDocument>>, { kind: "ok" }>): string {
  if (r.kind === "conflict") return "This document has already been reviewed. Refresh the page.";
  if (r.kind === "forbidden") return "You can't review this document. Nobody reviews their own.";
  return failMessage(r);
}

const STAGE: Record<UploadStage, (name: string) => string> = {
  uploading: (n) => `Uploading ${n}…`,
  checking: (n) => `Checking ${n} for malware…`,
};

function UploadDialog({
  api,
  scope,
  putFetch,
  onClose,
  onDone,
}: {
  api: ApiClient;
  scope: DocumentScope;
  putFetch?: typeof fetch;
  onClose: () => void;
  onDone: (d: EmployeeDocument) => void;
}) {
  const [type, setType] = useState<DocumentType | "">("");
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<{ type?: string; file?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<UploadStage | null>(null);
  const [over, setOver] = useState(false);
  // The stored upload whose scan was pending, for the file it was made from: Upload again only
  // completes it, so a retry leaves no second pending file (Codex, IMP-120).
  const [pending, setPending] = useState<{ file: File; id: string } | null>(null);
  const id = useId();

  async function submit() {
    const e = { type: type ? undefined : "Choose the document type.", file: file ? undefined : "Choose a file to upload." };
    setErrors(e);
    setProblem(null);
    if (e.type || e.file || !file || !type) return;
    setBusy(true);
    const up = await uploadFile(api, file, { fetch: putFetch, onStage: setStage, resume: pending?.file === file ? pending.id : undefined });
    if (up.kind === "signed_out") return goToSignIn();
    if (up.kind === "failed") {
      setBusy(false);
      setStage(null);
      setPending(up.pendingFileId ? { file, id: up.pendingFileId } : null);
      return setProblem(up.message);
    }
    setPending(null);
    const r = await attachDocument(api, scope, up.file.id, type);
    setBusy(false);
    setStage(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    setProblem(r.kind === "invalid" && r.fields.documentType ? "Choose the document type." : failMessage(r));
  }

  function choose(f: File | undefined) {
    if (!f) return;
    setFile(f);
    setErrors((x) => ({ ...x, file: undefined }));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Upload a document"
      description={scope.kind === "me" ? "HR reviews what you upload before it shows as verified." : "A document you upload is verified at once."}
      submitLabel="Upload"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <SelectField
        label="Document type"
        value={type}
        error={errors.type}
        disabled={busy}
        onChange={(e) => {
          setType(e.target.value as DocumentType);
          setErrors((x) => ({ ...x, type: undefined }));
        }}
        options={[{ value: "", label: "Choose a type" }, ...DOCUMENT_TYPES]}
      />
      <div className="grid gap-1.5">
        <span className="text-[13px] text-ac-fg">File</span>
        <label
          onDragOver={(e: DragEvent) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e: DragEvent) => {
            e.preventDefault();
            setOver(false);
            if (!busy) choose(e.dataTransfer.files[0]);
          }}
          className={cn(
            // Payslips.dc.html .dropz (L855-856): dashed, centred, surface-2; hover primary-soft.
            "grid cursor-pointer justify-items-center gap-1 rounded-xl border-[1.5px] border-dashed border-ac-border-strong bg-ac-surface-2 px-4 py-[18px] text-center transition-colors motion-reduce:transition-none hover:border-ac-ring hover:bg-ac-primary-soft has-[input:focus-visible]:ring-[3px] has-[input:focus-visible]:ring-ac-ring/50",
            over && "border-ac-ring bg-ac-primary-soft",
            errors.file && "border-ac-error",
          )}
        >
          <Upload aria-hidden="true" className="size-[18px] text-ac-muted" />
          <span className="text-[13px] font-semibold text-ac-fg">Choose a file</span>
          <span className="text-[12px] text-ac-muted">or drop it here</span>
          <span id={`${id}-h`} className="text-[12px] text-ac-muted">
            {UPLOAD_HINT}
          </span>
          <input
            type="file"
            className="sr-only"
            accept={UPLOAD_ACCEPT}
            disabled={busy}
            aria-invalid={errors.file ? true : undefined}
            aria-describedby={[`${id}-h`, errors.file ? `${id}-e` : ""].filter(Boolean).join(" ")}
            onChange={(e) => choose(e.target.files?.[0])}
          />
        </label>
        {file && (
          <div className="flex items-center gap-3 rounded-xl border border-ac-border bg-ac-surface-2 px-3 py-2.5">
            <FileText aria-hidden="true" className="size-5 shrink-0 text-ac-error" />
            <div className="grid min-w-0 flex-1">
              <span className="truncate text-[12.5px] font-semibold text-ac-fg">{file.name}</span>
              <span className="text-[11.5px] text-ac-muted">{formatSize(file.size)}</span>
            </div>
            <button type="button" aria-label="Remove file" className="rounded-md p-1 text-ac-muted hover:bg-ac-hover hover:text-ac-fg" disabled={busy} onClick={() => setFile(null)}>
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        )}
        {errors.file && (
          <p id={`${id}-e`} className="text-[12px] text-ac-error">
            {errors.file}
          </p>
        )}
        {stage && file && (
          <div role="status" className="grid gap-1.5">
            <span className="text-[12px] text-ac-muted">{STAGE[stage](file.name)}</span>
            <span aria-hidden="true" className="h-[3px] overflow-hidden rounded-full bg-ac-hover">
              <span className={cn("block h-full rounded-full bg-ac-primary transition-[width] duration-500 motion-reduce:transition-none", stage === "uploading" ? "w-1/2" : "w-11/12")} />
            </span>
          </div>
        )}
      </div>
    </FormDialog>
  );
}

function RejectDialog({ api, employeeId, doc, onClose, onDone }: { api: ApiClient; employeeId: string; doc: EmployeeDocument; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();

  async function submit() {
    const t = note.trim();
    if (!t || t.length > 1000) return setError("Tell the employee what to fix.");
    setError(undefined);
    setBusy(true);
    const r = await rejectDocument(api, employeeId, doc.id, t);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone();
    setProblem(r.kind === "invalid" ? "Tell the employee what to fix, in up to 1000 characters." : reviewProblem(r));
  }

  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title={`Reject ${documentLabel(doc.documentType)}`} submitLabel="Reject" tone="danger" busy={busy} problem={problem} onSubmit={submit}>
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-[13px] text-ac-fg">
          What to fix
        </label>
        <textarea
          id={id}
          rows={3}
          maxLength={1000}
          value={note}
          disabled={busy}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-e` : undefined}
          onChange={(e) => setNote(e.target.value)}
          className="min-h-[84px] rounded-lg border border-ac-border bg-ac-card px-3 py-2 text-[13px] text-ac-fg outline-none focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 aria-invalid:border-ac-error"
        />
        {error && (
          <p id={`${id}-e`} className="text-[12px] text-ac-error">
            {error}
          </p>
        )}
      </div>
    </FormDialog>
  );
}
