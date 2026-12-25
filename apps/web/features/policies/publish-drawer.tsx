"use client";
// Publish a new version (IMP-177; D-66; Handbook.dc.html "Publish a new handbook version" drawer
// L1702-1765; audit G6, G7, UX-E-010): a right-hand drawer with the version label and the effective
// date on one row, the version's chapters from the draft or an uploaded PDF (scanned first; with
// chapters it is an optional extra), who is asked (Z-38b), the due date (Z-38a), the summary of
// changes and whether to tell people. Publishing never replaces an earlier version, and it removes
// the document's draft (the API does both in one transaction). The API checks every rule again.
import { useEffect, useId, useRef, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { CircleAlert, Send, Upload, X } from "lucide-react";
import { Busy, SelectField, TextField, buttonClass, primaryClass, IconTip } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { FileChip, FileDropZone } from "@/features/files/file-parts";
import { formatSize, uploadFile } from "@/features/files/upload";
import { AudiencePicker, Check, TextArea } from "./policy-fields";
import {
  AUDIENCE_KINDS,
  CONFLICTS,
  POLICY_ACCEPT,
  POLICY_UPLOAD_HINT,
  audienceError,
  chapterPointer,
  dueError,
  effectiveError,
  labelError,
  longTextError,
  pdfError,
  publishVersion,
  type PolicyAudienceKind,
  type PolicyChapterInput,
  type PolicyDocument,
} from "./policies-client";

const refusal = (r: Fail) => (r.kind === "conflict" && r.code && CONFLICTS[r.code] ? CONFLICTS[r.code]! : failMessage(r));

export function PublishDrawer({
  api,
  doc,
  today,
  dueDays,
  chapters,
  label: startLabel = "",
  summary: startSummary = "",
  draftVersion,
  onClose,
  onPublished,
}: {
  api: ApiClient;
  doc: PolicyDocument;
  today: string;
  dueDays: number;
  /** The version's chapters (from the draft), or null to publish an uploaded PDF only. */
  chapters: PolicyChapterInput[] | null;
  label?: string;
  summary?: string;
  /** The ETag of the draft being published; the API refuses a publish over a draft it does not name. */
  draftVersion?: string;
  onClose: () => void;
  onPublished: (d: PolicyDocument) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [label, setLabel] = useState(startLabel);
  const [from, setFrom] = useState(today);
  const [summary, setSummary] = useState(startSummary);
  const [notify, setNotify] = useState(true);
  const [due, setDue] = useState("");
  const [kind, setKind] = useState<PolicyAudienceKind>("everyone");
  const [ids, setIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<{ file?: string; label?: string; from?: string; summary?: string; due?: string; audience?: string }>({});
  const [stage, setStage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const busy = stage !== null;
  const inFlight = useRef(false);
  useEffect(() => {
    inFlight.current = busy;
  }, [busy]);
  const next = (doc.current?.versionNumber ?? 0) + 1;
  const shownLabel = label.trim() && !labelError(label) ? label.trim() : String(next);
  const withText = !!chapters && chapters.length > 0;

  async function submit() {
    if (busy || inFlight.current) return;
    const e = {
      file: file ? pdfError(file) : withText ? undefined : "Choose the PDF to publish.",
      label: labelError(label),
      from: effectiveError(from, today),
      summary: longTextError(summary, "summary of changes"),
      due: doc.acknowledgementRequired ? dueError(due, today) : undefined,
      audience: audienceError(kind, ids),
    };
    setErrors(e);
    setProblem(null);
    if (Object.values(e).some(Boolean)) return;
    inFlight.current = true;
    let fileId: string | undefined;
    if (file) {
      setStage("Uploading…");
      const up = await uploadFile(api, file, { purpose: "policy_document", onStage: (s) => setStage(s === "uploading" ? "Uploading…" : "Checking for malware…") });
      if (up.kind === "signed_out") return goToSignIn();
      if (up.kind !== "ok") {
        setStage(null);
        return setErrors({ file: up.message });
      }
      fileId = up.file.id;
    }
    setStage("Publishing…");
    const r = await publishVersion(api, doc.id, {
      ...(fileId ? { fileId } : {}),
      ...(withText ? { chapters: chapters! } : {}),
      versionLabel: label.trim() || null,
      ...(draftVersion ? { draftVersion } : {}),
      effectiveFrom: from,
      changeSummary: summary.trim() || null,
      notify,
      ...(doc.acknowledgementRequired && due ? { dueOn: due } : {}),
      ...(kind === "everyone" ? {} : { audience: { kind, ids } }),
    });
    setStage(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onPublished(r.data);
    if (r.kind === "conflict" && r.code === "version_label_taken") return setErrors({ label: CONFLICTS.version_label_taken });
    if (r.kind === "conflict" && r.code === "draft_pending")
      return setProblem("This document has a draft of the next version. Publish from the draft, or discard it first, so nobody's work is lost.");
    if (r.kind === "conflict" && r.code === "draft_changed")
      return setProblem("The draft changed or was published since you opened it. Close this, reload the draft and check it before publishing.");
    if (r.kind === "invalid") {
      const f = r.fields;
      if (f.versionLabel) return setErrors({ label: 'Write the version as numbers and dots, such as "4.2".' });
      if (f.effectiveFrom) return setErrors({ from: "Choose an effective date within a year of today." });
      if (f.dueOn) return setErrors({ due: "Choose a due date from today to a year ahead." });
      if (Object.keys(f).some((k) => k.startsWith("audience"))) return setErrors({ audience: "Choose the company's own, each once. One may have been removed: choose again." });
      const at = Object.keys(f).map(chapterPointer).find(Boolean);
      if (at) return setProblem(`Chapter ${at[0] + 1} was refused: correct it in the draft, then publish again.`);
      if (f.fileId) return setErrors({ file: "Upload the PDF again: it is not ready to publish." });
    }
    setProblem(refusal(r));
  }

  return (
    <Sheet open onOpenChange={(o) => !o && !busy && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="inset-y-3 right-3 h-[calc(100%-24px)] w-[480px] max-w-[calc(100%-24px)] gap-0 overflow-hidden rounded-[16px] border border-ac-border bg-ac-popover text-ac-fg shadow-(--ac-shadow-pop) sm:max-w-[480px]"
      >
        <div className="flex flex-none items-center gap-3 border-b border-ac-border px-5 py-4">
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-[16px] font-semibold text-ac-fg">Publish version {shownLabel}</SheetTitle>
            <SheetDescription className="mt-0.5 text-[12px] text-ac-muted">
              {doc.title}. The people you choose see the new version{doc.acknowledgementRequired ? " and are asked to acknowledge it" : " (this document asks for no acknowledgement)"}. Earlier versions stay as they are.
            </SheetDescription>
          </div>
          <IconTip tip="Close">
            <button
              type="button"
              aria-label="Close"
              disabled={busy}
              onClick={onClose}
              className="ac-hit grid size-8 place-items-center rounded-xs text-ac-fg-2 outline-none transition-colors duration-(--duration-fast) hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-60"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
        </div>
        <form
          noValidate
          onSubmit={(ev) => {
            ev.preventDefault();
            void submit();
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Version (optional)"
                value={label}
                maxLength={14}
                disabled={busy}
                error={errors.label}
                hint={`Such as "4.3". Empty shows "Version ${next}".`}
                onChange={(e) => setLabel(e.target.value)}
              />
              <TextField
                label="Effective from"
                type="date"
                value={from}
                disabled={busy}
                error={errors.from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </div>
            <p className="-mt-2 text-[12px] text-ac-muted">A later date keeps the current version in force until then; the new one is asked for at once.</p>
            {withText && (
              <p className="rounded-sm bg-ac-surface-2 p-3 text-[13px] text-ac-fg-2">
                Publishes the draft&apos;s {chapters!.length} {chapters!.length === 1 ? "chapter" : "chapters"}, {chapters!.filter((c) => c.changed).length} marked as changed. Readers
                must read every changed chapter before they acknowledge.
              </p>
            )}
            <div className="grid gap-1.5">
              <p className="text-[13px] text-ac-fg">{withText ? "A PDF to attach (optional)" : "The document"}</p>
              {file ? (
                <FileChip name={file.name} detail={errors.file ?? stage ?? formatSize(file.size)} tone={errors.file ? "error" : "muted"} disabled={busy} onRemove={() => setFile(null)} />
              ) : (
                <FileDropZone
                  title="Choose the PDF"
                  sub="or drop it here"
                  hint={withText ? `${POLICY_UPLOAD_HINT}. Without one, the PDF is drawn from the chapters.` : POLICY_UPLOAD_HINT}
                  hintId={`${id}-h`}
                  accept={POLICY_ACCEPT}
                  invalid={!!errors.file}
                  errorId={`${id}-e`}
                  disabled={busy}
                  onFiles={(fs) => {
                    setFile(fs[0] ?? null);
                    setErrors({ ...errors, file: fs[0] ? pdfError(fs[0]) : undefined });
                  }}
                />
              )}
              {errors.file && !file && (
                <p id={`${id}-e`} className="text-[12px] text-ac-error">
                  {errors.file}
                </p>
              )}
            </div>
            <SelectField
              label="Who is asked"
              value={kind}
              disabled={busy}
              options={AUDIENCE_KINDS.map((k) => ({ value: k.value, label: k.value === "everyone" ? "Everyone" : `Chosen ${k.label.toLowerCase()}` }))}
              hint="Fixed for this version. People who join a chosen branch, department or role later are asked too."
              onChange={(e) => {
                setKind(e.target.value as PolicyAudienceKind);
                setIds([]);
                setErrors({ ...errors, audience: undefined });
              }}
            />
            {kind !== "everyone" && <AudiencePicker api={api} kind={kind} ids={ids} error={errors.audience} disabled={busy} onChange={setIds} />}
            {doc.acknowledgementRequired && (
              <TextField
                label="Acknowledge by (optional)"
                type="date"
                value={due}
                min={today}
                disabled={busy}
                error={errors.due}
                hint={`Leave it empty for ${dueDays} days after publishing.`}
                onChange={(e) => setDue(e.target.value)}
              />
            )}
            <TextArea label="What changed (optional)" value={summary} disabled={busy} error={errors.summary} onChange={setSummary} hint="Shown to employees with the new version." />
            <Check
              label="Tell employees"
              hint="In the app, and by email where your company sends email and each person's choices allow."
              checked={notify}
              disabled={busy}
              onChange={setNotify}
            />
            {stage && (
              <p role="status" className="flex items-center gap-2 text-[13px] text-ac-fg-2">
                <Upload aria-hidden="true" className="size-4" />
                {stage}
              </p>
            )}
          </div>
          {/* The refusal sits by the buttons just pressed, not above the fields (UX-F-047). */}
          {problem && (
            <p role="alert" className="mx-5 mb-3 flex flex-none items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
              {problem}
            </p>
          )}
          <div className="flex flex-none justify-end gap-2 border-t border-ac-glass-border bg-ac-popover px-5 py-3.5">
            <button type="button" className={buttonClass} disabled={busy} onClick={onClose}>
              Cancel
            </button>
            {/* aria-disabled, not disabled, while busy: the button keeps focus (UX-F-040). */}
            <button type="submit" className={primaryClass} aria-disabled={busy || undefined}>
              <Busy busy={busy} label="Publishing…" icon={Send}>
                Publish
              </Busy>
            </button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
