"use client";
// Policies, HR's view (IMP-177; owner decision 2026-12-16 item 27; PORT-004; Handbook.dc.html: the
// "Publish new version" drawer, the Acknowledgements tab with "People who haven't acknowledged" and
// "Remind N pending", the Versions tab). HR (policies.manage, all branches) adds documents, publishes
// each new version as a scanned PDF (everyone is asked again; employees are told in the app, never by
// email), edits a document's acknowledgement setting or archives it, sees who has not acknowledged and
// reminds them once a day. The default for new documents is a versioned setting an org admin can lock.
import { useId, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { CircleAlert, FilePlus2, FileText, Lock, Send, Upload } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  PageHeader,
  SelectField,
  StatusPill,
  TextField,
  buttonClass,
  cardClass,
  inputClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { FileChip, FileDropZone } from "@/features/files/file-parts";
import { formatSize, uploadFile } from "@/features/files/upload";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { dayLabel, lockLine } from "@/features/policy-settings/policy-settings-logic";
import { formatDate, formatDateTime } from "@/features/security/format";
import {
  CATEGORIES,
  CONFLICTS,
  POLICY_ACCEPT,
  POLICY_UPLOAD_HINT,
  AUDIENCE_KINDS,
  acknowledgedLine,
  audienceError,
  audienceLine,
  audienceOptions,
  categoryLabel,
  createDocument,
  dueError,
  effectiveError,
  getDocument,
  getSettings,
  listDocuments,
  longTextError,
  pdfError,
  publishVersion,
  remindPending,
  saveSettings,
  settingsDaysErrors,
  titleError,
  updateDocument,
  type PolicyAudienceKind,
  type PolicyCategory,
  type PolicyDocument,
  type SettingsDays,
} from "./policies-client";

/** " · due 31 Dec 2026" for a version that asks for acknowledgement (Z-38a). */
const dueText = (d: PolicyDocument) => (d.current?.dueOn && d.acknowledgementRequired && !d.archived ? ` · due ${dayLabel(d.current.dueOn)}` : "");
import { useOpenPdf } from "./policies-reader";

/** One sentence for a refusal on this page. */
function refusal(r: Fail): string {
  return r.kind === "conflict" && r.code && CONFLICTS[r.code] ? CONFLICTS[r.code]! : failMessage(r);
}

function TextArea({ label, value, onChange, error, disabled, hint }: { label: string; value: string; onChange: (v: string) => void; error?: string; disabled?: boolean; hint?: string }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[13px] text-ac-fg">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        maxLength={600}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") || undefined}
        className={cn(inputClass, "h-auto min-h-20 resize-y py-2")}
      />
      {hint && (
        <p id={`${id}-h`} className="text-[12px] text-ac-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-e`} className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
    </div>
  );
}

function Check({ label, checked, onChange, disabled, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  return (
    <label className="flex items-start gap-2 text-[13px] text-ac-fg">
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-ac-primary" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="grid gap-0.5">
        {label}
        {hint && <span className="text-[12px] text-ac-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** Z-38b: the chosen branches, departments or roles, as a group of checkboxes. */
function AudiencePicker({
  api,
  kind,
  ids,
  error,
  disabled,
  onChange,
}: {
  api: ApiClient;
  kind: Exclude<PolicyAudienceKind, "everyone">;
  ids: string[];
  error?: string;
  disabled?: boolean;
  onChange: (ids: string[]) => void;
}) {
  const [state] = useLoad(() => audienceOptions(api), [api]);
  const id = useId();
  const label = AUDIENCE_KINDS.find((k) => k.value === kind)!.label;
  if (state.kind === "loading") return <p className="text-[13px] text-ac-fg-2">Loading the {label.toLowerCase()}…</p>;
  if (state.kind !== "ok") return <p className="text-[13px] text-ac-error">{failMessage(state as Fail)}</p>;
  const options = state.data[kind];
  return (
    <fieldset aria-describedby={error ? `${id}-e` : undefined} className="grid gap-1.5">
      <legend className="mb-1 text-[13px] text-ac-fg">{label}</legend>
      {options.length === 0 && <p className="text-[13px] text-ac-fg-2">There are none yet.</p>}
      <div className="grid max-h-48 gap-1.5 overflow-y-auto">
        {options.map((o) => (
          <Check
            key={o.id}
            label={o.name}
            checked={ids.includes(o.id)}
            disabled={disabled}
            onChange={(on) => onChange(on ? [...ids, o.id] : ids.filter((x) => x !== o.id))}
          />
        ))}
      </div>
      {error && (
        <p id={`${id}-e`} className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
    </fieldset>
  );
}

type DocForm = { title: string; category: PolicyCategory; description: string; acknowledgementRequired: boolean; archived: boolean };

/** Add or change a document: title, category, description, acknowledgement and (when changing) archived. */
function DocumentDialog({
  api,
  open,
  onOpenChange,
  existing,
  defaultAcknowledgement,
  onSaved,
}: {
  api: ApiClient;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  existing?: PolicyDocument;
  defaultAcknowledgement: boolean;
  onSaved: (d: PolicyDocument) => void;
}) {
  const start: DocForm = existing
    ? { title: existing.title, category: existing.category, description: existing.description ?? "", acknowledgementRequired: existing.acknowledgementRequired, archived: existing.archived }
    : { title: "", category: "policy", description: "", acknowledgementRequired: defaultAcknowledgement, archived: false };
  const [f, setF] = useState<DocForm>(start);
  const [errors, setErrors] = useState<{ title?: string; description?: string }>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    const e = { title: titleError(f.title), description: longTextError(f.description, "description") };
    setErrors(e);
    setProblem(null);
    if (e.title || e.description) return;
    setBusy(true);
    const description = f.description.trim() || null;
    const r = existing
      ? await updateDocument(api, existing.id, existing.version, { title: f.title.trim(), category: f.category, description, acknowledgementRequired: f.acknowledgementRequired, archived: f.archived })
      : await createDocument(api, { title: f.title.trim(), category: f.category, description, acknowledgementRequired: f.acknowledgementRequired });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(r.data);
    if (r.kind === "conflict" && r.code === "title_taken") return setErrors({ title: CONFLICTS.title_taken });
    if (r.kind === "invalid") return setErrors({ title: r.fields.title ? "Enter a title of 1 to 150 characters." : undefined, description: r.fields.description ? "Keep the description to 500 characters." : undefined });
    setProblem(r.kind === "stale" ? "Someone else changed this document. Close and open it again." : refusal(r));
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={existing ? "Edit document" : "Add a policy document"}
      description={existing ? undefined : "Add the document, then publish its first version as a PDF."}
      submitLabel={existing ? "Save changes" : "Add document"}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Title" value={f.title} maxLength={150} disabled={busy} error={errors.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      <SelectField label="Category" value={f.category} options={CATEGORIES} disabled={busy} onChange={(e) => setF({ ...f, category: e.target.value as PolicyCategory })} />
      <TextArea label="Description (optional)" value={f.description} disabled={busy} error={errors.description} onChange={(v) => setF({ ...f, description: v })} />
      <Check
        label="Ask employees to acknowledge each new version"
        checked={f.acknowledgementRequired}
        disabled={busy}
        onChange={(v) => setF({ ...f, acknowledgementRequired: v })}
      />
      {existing && (
        <Check
          label="Archived"
          hint="Hidden from employees, and asks no acknowledgement. You can restore it."
          checked={f.archived}
          disabled={busy}
          onChange={(v) => setF({ ...f, archived: v })}
        />
      )}
    </FormDialog>
  );
}

/** Publish a new version: the PDF (uploaded and scanned first), the effective date, what changed, and whether to tell people. */
function PublishDialog({
  api,
  doc,
  today,
  dueDays,
  open,
  onOpenChange,
  onPublished,
}: {
  api: ApiClient;
  doc: PolicyDocument;
  today: string;
  dueDays: number;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onPublished: (d: PolicyDocument) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [from, setFrom] = useState(today);
  const [summary, setSummary] = useState("");
  const [notify, setNotify] = useState(true);
  const [due, setDue] = useState("");
  const [kind, setKind] = useState<PolicyAudienceKind>("everyone");
  const [ids, setIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<{ file?: string; from?: string; summary?: string; due?: string; audience?: string }>({});
  const [stage, setStage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const busy = stage !== null;
  const next = (doc.current?.versionNumber ?? 0) + 1;

  async function submit() {
    const e = {
      file: file ? pdfError(file) : "Choose the PDF to publish.",
      from: effectiveError(from, today),
      summary: longTextError(summary, "summary of changes"),
      due: doc.acknowledgementRequired ? dueError(due, today) : undefined,
      audience: audienceError(kind, ids),
    };
    setErrors(e);
    setProblem(null);
    if (e.file || e.from || e.summary || e.due || e.audience || !file) return;
    setStage("Uploading…");
    const up = await uploadFile(api, file, { purpose: "policy_document", onStage: (s) => setStage(s === "uploading" ? "Uploading…" : "Checking for malware…") });
    if (up.kind === "signed_out") return goToSignIn();
    if (up.kind !== "ok") {
      setStage(null);
      return setErrors({ file: up.message });
    }
    setStage("Publishing…");
    const r = await publishVersion(api, doc.id, {
      fileId: up.file.id,
      effectiveFrom: from,
      changeSummary: summary.trim() || null,
      notify,
      ...(doc.acknowledgementRequired && due ? { dueOn: due } : {}),
      ...(kind === "everyone" ? {} : { audience: { kind, ids } }),
    });
    setStage(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onPublished(r.data);
    if (r.kind === "invalid" && r.fields.effectiveFrom) return setErrors({ from: "Choose an effective date within a year of today." });
    if (r.kind === "invalid" && r.fields.dueOn) return setErrors({ due: "Choose a due date from today to a year ahead." });
    if (r.kind === "invalid" && Object.keys(r.fields).some((k) => k.startsWith("audience"))) {
      return setErrors({ audience: "Choose the company's own, each once. One may have been removed: choose again." });
    }
    setProblem(refusal(r));
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Publish version ${next}`}
      description={`${doc.title}. The people you choose see the new version${doc.acknowledgementRequired ? " and are asked to acknowledge it" : " (this document asks for no acknowledgement)"}.`}
      submitLabel="Publish"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-1.5">
        <p className="text-[13px] text-ac-fg">The document</p>
        {file ? (
          <FileChip name={file.name} detail={errors.file ?? stage ?? formatSize(file.size)} tone={errors.file ? "error" : "muted"} disabled={busy} onRemove={() => setFile(null)} />
        ) : (
          <FileDropZone
            title="Choose the PDF"
            sub="or drop it here"
            hint={POLICY_UPLOAD_HINT}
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
      <TextField
        label="Effective from"
        type="date"
        value={from}
        disabled={busy}
        error={errors.from}
        hint="A later date keeps the current version in force until then; the new one is asked for at once."
        onChange={(e) => setFrom(e.target.value)}
      />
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
    </FormDialog>
  );
}

/** One document: actions, who has not acknowledged, and its versions. */
function DocumentDetail({
  api,
  doc,
  timeZone,
  today,
  dueDays,
  defaultAcknowledgement,
  onChanged,
  openUrl,
}: {
  api: ApiClient;
  doc: PolicyDocument;
  timeZone: string;
  today: string;
  dueDays: number;
  defaultAcknowledgement: boolean;
  onChanged: () => void;
  openUrl: (url: string) => void;
}) {
  const [state, reload] = useLoad(() => getDocument(api, doc.id), [api, doc.id, doc.version, doc.current?.id]);
  const [dialog, setDialog] = useState<"publish" | "edit" | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [reminding, setReminding] = useState(false);
  const pdf = useOpenPdf(api, openUrl);
  if (state.kind === "loading") return <LoadingRows rows={2} label={`Loading ${doc.title}`} />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const { document: d, history, people, lastRemindedAt } = state.data;
  const waiting = people.filter((p) => !p.acknowledgedAt);
  const shown = showAll ? people : waiting;
  const asks = d.acknowledgementRequired && !d.archived && !!d.current;

  async function remind() {
    setMessage(null);
    setProblem(null);
    setReminding(true);
    const r = await remindPending(api, d.id);
    setReminding(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(refusal(r));
    setMessage(r.data.reminded === 0 ? "Nobody is waiting: everyone has acknowledged." : `${r.data.reminded} ${r.data.reminded === 1 ? "person was" : "people were"} reminded in the app.`);
    reload();
  }

  return (
    <section aria-labelledby="policy-detail-h" className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <h2 id="policy-detail-h" className="text-[16px] font-semibold break-words text-ac-fg">
            {d.title}
          </h2>
          <p className="text-[12px] text-ac-muted">
            {categoryLabel(d.category)}
            {d.current ? ` · Version ${d.current.versionNumber}, effective ${dayLabel(d.current.effectiveFrom)}${dueText(d)}` : " · No version yet"} · {acknowledgedLine(d)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!d.archived && (
            <button type="button" className={primaryClass} onClick={() => setDialog("publish")}>
              <Send aria-hidden="true" className="size-4" />
              {d.current ? "Publish new version" : "Publish first version"}
            </button>
          )}
          {d.current?.file && (
            <button type="button" className={buttonClass} disabled={pdf.opening !== null} onClick={() => void pdf.open(d.current!.file!.id)}>
              <FileText aria-hidden="true" className="size-4" />
              <Busy busy={pdf.opening !== null} label="Opening…">
                Open PDF
              </Busy>
            </button>
          )}
          <button type="button" className={buttonClass} onClick={() => setDialog("edit")}>
            Edit
          </button>
        </div>
      </div>
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {(problem || pdf.problem) && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem ?? pdf.problem}
        </p>
      )}

      {asks && (
        <section aria-labelledby="policy-people-h" className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="policy-people-h" className="text-[14px] font-semibold text-ac-fg">
              {showAll ? "Everyone asked" : `People who haven't acknowledged (${waiting.length})`}
            </h3>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonClass} aria-pressed={showAll} onClick={() => setShowAll(!showAll)}>
                {showAll ? "Show only those waiting" : "Show everyone"}
              </button>
              <button type="button" className={buttonClass} disabled={reminding || waiting.length === 0} onClick={() => void remind()}>
                <Busy busy={reminding} label="Reminding…">
                  Remind {waiting.length} waiting
                </Busy>
              </button>
            </div>
          </div>
          {lastRemindedAt && <p className="text-[12px] text-ac-muted">Last reminded {formatDateTime(lastRemindedAt, timeZone)}. Reminders are in the app, once a day.</p>}
          {shown.length === 0 ? (
            <p className="text-[13px] text-ac-fg-2">Everyone asked has acknowledged version {d.current!.versionNumber}.</p>
          ) : (
            <div role="region" aria-label="Acknowledgements table" tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
              <table className="w-full min-w-[560px] text-left text-[13px]">
                <thead className="text-[12px] text-ac-muted">
                  <tr className="border-b border-ac-border">
                    <th scope="col" className="py-2 pr-3 font-medium">Employee</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Department</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Version {d.current!.versionNumber}</th>
                    <th scope="col" className="py-2 font-medium">Last acknowledged</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((p) => (
                    <tr key={p.employeeId} className="border-b border-ac-border last:border-0">
                      <td className="py-2 pr-3">
                        <span className="font-medium text-ac-fg">{p.name}</span> <span className="text-ac-muted">{p.employeeCode}</span>
                      </td>
                      <td className="py-2 pr-3 text-ac-fg-2">{p.department ?? "—"}</td>
                      <td className="py-2 pr-3">
                        {p.acknowledgedAt ? (
                          <StatusPill status="approved" label={`Acknowledged ${formatDate(p.acknowledgedAt, timeZone)}`} />
                        ) : d.current?.dueOn && d.current.dueOn < today ? (
                          <StatusPill status="rejected" label="Overdue" />
                        ) : (
                          <StatusPill status="pending" label="Waiting" />
                        )}
                      </td>
                      <td className="py-2 text-ac-fg-2">{p.lastAcknowledgedVersion != null ? `Version ${p.lastAcknowledgedVersion}` : "Never"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section aria-labelledby="policy-versions-h" className="grid gap-2">
        <h3 id="policy-versions-h" className="text-[14px] font-semibold text-ac-fg">
          Versions
        </h3>
        {history.length === 0 ? (
          <p className="text-[13px] text-ac-fg-2">No version is published yet. Publish the first one as a PDF.</p>
        ) : (
          <ul className="grid gap-2">
            {history.map((v) => (
              <li key={v.id} className="grid gap-0.5 rounded-lg border border-ac-border px-3 py-2 text-[13px]">
                <span className="font-medium text-ac-fg">
                  Version {v.versionNumber} · effective {dayLabel(v.effectiveFrom)}
                  {v.dueOn ? ` · due ${dayLabel(v.dueOn)}` : ""}
                </span>
                <span className="text-[12px] text-ac-fg-2">For {audienceLine(v.audience).replace(/^./, (c) => c.toLowerCase())}</span>
                <span className="text-[12px] text-ac-muted">
                  {v.file ? `${v.file.originalName} · ` : ""}published {formatDate(v.publishedAt, timeZone)}
                  {v.publishedBy ? ` by ${v.publishedBy}` : ""} · {v.acknowledgements ?? 0} acknowledged
                </span>
                {v.changeSummary && <span className="text-ac-fg-2">{v.changeSummary}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {dialog === "publish" && (
        <PublishDialog
          api={api}
          doc={d}
          today={today}
          dueDays={dueDays}
          open
          onOpenChange={(o) => !o && setDialog(null)}
          onPublished={(next) => {
            setDialog(null);
            setMessage(`Version ${next.current?.versionNumber} is published.${next.acknowledgementRequired ? " The people it is for are asked to acknowledge it." : ""}`);
            onChanged();
          }}
        />
      )}
      {dialog === "edit" && (
        <DocumentDialog
          api={api}
          open
          existing={d}
          defaultAcknowledgement={defaultAcknowledgement}
          onOpenChange={(o) => !o && setDialog(null)}
          onSaved={() => {
            setDialog(null);
            setMessage("Changes saved.");
            onChanged();
          }}
        />
      )}
    </section>
  );
}

/** The policies settings: the acknowledgement default for new documents, with its source and lock. */
function SettingsCard({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [days, setDays] = useState<SettingsDays | null>(null);
  const [dayErrors, setDayErrors] = useState<Partial<Record<keyof SettingsDays, string>>>({});
  if (state.kind === "loading") return <LoadingRows rows={1} label="Loading the policies settings" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const lock = area.kind === "ok" ? area.data.data.find((x) => x.area === "policies")?.lock : undefined;
  const f: SettingsDays = days ?? {
    acknowledgementDays: String(s.acknowledgementDays),
    reminderFirstDays: String(s.reminderFirstDays),
    reminderLastDays: String(s.reminderLastDays),
  };

  async function save(acknowledgementDefault: boolean, d: SettingsDays, done: string | null) {
    setProblem(null);
    setSaved(null);
    setBusy(true);
    const r = await saveSettings(
      api,
      { acknowledgementDefault, acknowledgementDays: Number(d.acknowledgementDays), reminderFirstDays: Number(d.reminderFirstDays), reminderLastDays: Number(d.reminderLastDays) },
      state.kind === "ok" ? (state.etag ?? s.version) : s.version,
    );
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") setProblem(r.kind === "stale" ? "Someone else changed the settings. They are shown again." : refusal(r));
    else {
      setDays(null);
      setSaved(done);
    }
    reload();
  }
  const saved0: SettingsDays = { acknowledgementDays: String(s.acknowledgementDays), reminderFirstDays: String(s.reminderFirstDays), reminderLastDays: String(s.reminderLastDays) };
  function toggle(v: boolean) {
    void save(v, saved0, null);
  }
  function saveDays() {
    const e = settingsDaysErrors(f);
    setDayErrors(e);
    if (Object.keys(e).length) return;
    void save(s.acknowledgementDefault, f, "The days are saved.");
  }
  const dayField = (key: keyof SettingsDays, label: string, hint: string) => (
    <TextField
      label={label}
      type="number"
      inputMode="numeric"
      min={0}
      value={f[key]}
      hint={hint}
      error={dayErrors[key]}
      disabled={busy || !!lock}
      onChange={(e) => setDays({ ...f, [key]: e.target.value })}
    />
  );

  return (
    <section aria-labelledby="policy-settings-h" className={cn(cardClass, "grid gap-3 px-5 py-4")}>
      <h2 id="policy-settings-h" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg">
        Policies settings
        <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">Provisional</span>
      </h2>
      <p className="text-[12px] text-ac-muted">Source: {s.source}. Each change is a new version, and each document's own setting is versioned with it.</p>
      {lock && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(lock)}. Documents, new versions and these settings are read-only until an org admin unlocks them in Admin › Policy settings.
        </p>
      )}
      {problem && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem}
        </p>
      )}
      <Check
        label="New documents ask employees to acknowledge each version"
        hint="You can change it for each document."
        checked={s.acknowledgementDefault}
        disabled={busy || !!lock}
        onChange={(v) => toggle(v)}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        {dayField("acknowledgementDays", "Days to acknowledge", "A new version is due this many days after publishing.")}
        {dayField("reminderFirstDays", "First reminder (days before)", "0 turns it off.")}
        {dayField("reminderLastDays", "Last reminder (days before)", "0 turns it off. On the due date, managers and HR are told who is overdue.")}
      </div>
      {saved && (
        <p role="status" className="text-[13px] text-ac-fg-2">
          {saved}
        </p>
      )}
      <div>
        <button type="button" className={buttonClass} disabled={busy || !!lock} onClick={saveDays}>
          <Busy busy={busy} label="Saving…">
            Save the days
          </Busy>
        </button>
      </div>
    </section>
  );
}

export function HrPolicies({
  api,
  timeZone,
  today,
  openUrl = (url) => window.open(url, "_blank", "noopener,noreferrer") ?? window.location.assign(url),
}: {
  api: ApiClient;
  timeZone: string;
  today: string;
  openUrl?: (url: string) => void;
}) {
  const [state, reload] = useLoad(() => listDocuments(api), [api]);
  const [settings] = useLoad(() => getSettings(api), [api]);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const defaultAck = settings.kind === "ok" ? settings.data.acknowledgementDefault : true;
  const header = (
    <PageHeader
      title="Policies"
      description="Publish the handbook and policies as PDFs. Employees read each new version and acknowledge it; you see who hasn't."
      actions={
        <button type="button" className={primaryClass} onClick={() => setAdding(true)}>
          <FilePlus2 aria-hidden="true" className="size-4" />
          Add document
        </button>
      }
    />
  );
  const dialog = adding && (
    <DocumentDialog
      api={api}
      open
      defaultAcknowledgement={defaultAck}
      onOpenChange={setAdding}
      onSaved={(d) => {
        setAdding(false);
        setSelected(d.id);
        reload();
      }}
    />
  );
  if (state.kind === "loading")
    return (
      <>
        {header}
        <LoadingRows rows={3} label="Loading policy documents" />
      </>
    );
  if (state.kind !== "ok")
    return (
      <>
        {header}
        <ErrorState message={failMessage(state)} onRetry={reload} />
      </>
    );
  const docs = state.data.data;
  const current = docs.find((d) => d.id === selected) ?? null;
  const inUse = docs.filter((d) => !d.archived).length;
  const waiting = docs
    .filter((d) => d.current && d.acknowledgementRequired && !d.archived)
    .reduce((n, d) => n + (d.audience - d.acknowledged), 0);
  return (
    <>
      {header}
      {docs.length === 0 ? (
        <EmptyState title="No policy documents yet">Add the employee handbook or a policy, then publish its first version as a PDF.</EmptyState>
      ) : (
        <>
          <p role="status" className="text-[13px] text-ac-fg-2">
            {inUse} {inUse === 1 ? "document" : "documents"} in use · {waiting} {waiting === 1 ? "acknowledgement is" : "acknowledgements are"} waiting
          </p>
          <ul className="grid gap-2" aria-label="Policy documents">
            {docs.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  aria-pressed={d.id === selected}
                  onClick={() => setSelected(d.id === selected ? null : d.id)}
                  className={cn(
                    cardClass,
                    "grid w-full min-w-0 gap-1 px-4 py-3 text-left outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    d.id === selected && "border-ac-primary",
                  )}
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold break-words text-ac-fg">{d.title}</span>
                    {d.archived ? <StatusPill status="archived" label="Archived" /> : !d.current ? <StatusPill status="draft" label="Not published" /> : null}
                  </span>
                  <span className="text-[12px] text-ac-muted">
                    {categoryLabel(d.category)}
                    {d.current ? ` · Version ${d.current.versionNumber}, effective ${dayLabel(d.current.effectiveFrom)}${dueText(d)}` : ""} · {acknowledgedLine(d)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {current && (
            <DocumentDetail
              key={current.id}
              api={api}
              doc={current}
              timeZone={timeZone}
              today={today}
              dueDays={settings.kind === "ok" ? settings.data.acknowledgementDays : 14}
              defaultAcknowledgement={defaultAck}
              onChanged={reload}
              openUrl={openUrl}
            />
          )}
        </>
      )}
      <SettingsCard api={api} />
      {dialog}
    </>
  );
}
