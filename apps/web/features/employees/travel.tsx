"use client";
// Passport and visas (Z-41d, IMP-343; Profile.dc.html "Passport" and "Visas"). On My profile › Bank
// & IDs and HR's profile › Passport & visas tab; never the manager's. The passport number is shown
// masked ("••••9173"); HR managing the records reveals it for a reason, which the audit log keeps,
// and verifies the passport ("They'll verify the scan before it's updated"); any change clears the
// verification. Scans are chosen from the person's own documents. Expiry reminders come the
// company's travel reminder days ahead (60 by default). What the caller may do comes from the
// server's canEdit, canVerify and canReveal.
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Plus, Trash2 } from "lucide-react";
import { ErrorState, FormDialog, LoadingRows, SelectField, TextField, buttonClass, cardClass } from "@/components/app/kit";
import { SuggestField } from "@/features/organization/list-suggestions";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listDocuments } from "@/features/files/documents-client";
import { formatDate } from "./employees";
import { STATUS_LABEL } from "./skills-client";
import {
  ECR,
  ENTRIES,
  addVisa,
  ecrLabel,
  entriesLabel,
  getTravel,
  passportNumberError,
  removePassport,
  removeVisa,
  revealPassport,
  savePassport,
  updateVisa,
  verifyPassport,
  type Passport,
  type TravelScope,
  type TravelView,
  type Visa,
} from "./travel-client";

const smallButton =
  "inline-flex h-[26px] items-center gap-1 rounded-[6px] bg-ac-surface-2 px-2 text-[12px] font-semibold text-ac-link hover:bg-ac-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ac-focus";
const STATUS_TONE: Record<string, string> = {
  valid: "bg-ac-success-soft text-ac-fg",
  expiring: "bg-ac-warning-soft text-ac-fg",
  expired: "bg-ac-error-soft text-ac-fg",
};

type Dialog = { kind: "passport" } | { kind: "visa"; visa: Visa | null } | { kind: "reveal" } | null;

function useOwnDocuments(api: ApiClient, scope: TravelScope) {
  const [docs, setDocs] = useState<{ value: string; label: string }[]>([]);
  useEffect(() => {
    let live = true;
    void listDocuments(api, scope.kind === "me" ? { kind: "me" } : { kind: "employee", employeeId: scope.employeeId }).then((r) => {
      if (live && r.kind === "ok") setDocs(r.data.filter((d) => d.status !== "rejected").map((d) => ({ value: d.id, label: d.file.originalName })));
    });
    return () => {
      live = false;
    };
  }, [api, scope]);
  return docs;
}

/** The passport and visas, with the changes the caller may make. */
export function TravelPanel({ api, scope }: { api: ApiClient; scope: TravelScope }) {
  const key = scope.kind === "me" ? "me" : scope.employeeId;
  const [state, reload] = useLoad(() => getTravel(api, scope), [api, key]);
  const [fresh, setFresh] = useState<TravelView | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const v = fresh ?? (state.kind === "ok" ? state.data : null);

  const done = (text: string, next: TravelView) => {
    setDialog(null);
    setProblem(null);
    setMessage(text);
    setFresh(next);
  };
  async function act(run: () => ReturnType<typeof getTravel>, text: string, conflict: string) {
    setMessage(null);
    setProblem(null);
    const r = await run();
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return done(text, r.data);
    if (r.kind === "conflict" || r.kind === "stale") {
      setFresh(null);
      reload();
      return setProblem(r.kind === "stale" ? "This changed meanwhile. The latest is shown; try again." : conflict);
    }
    setProblem(failMessage(r));
  }

  if (state.kind === "loading" && !v) return <LoadingRows rows={3} label="Loading the passport and visas" />;
  if (!v)
    return (
      <ErrorState
        message={
          state.kind === "not_found"
            ? scope.kind === "me"
              ? "No employee record is linked to this account."
              : "This employee can't be found, or is outside your branches."
            : state.kind === "ok" || state.kind === "loading"
              ? ""
              : failMessage(state)
        }
        onRetry={reload}
      />
    );
  const p = v.passport;
  const employeeId = v.employeeId;
  return (
    <div className="grid min-w-0 gap-4">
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
      <section aria-labelledby={`passport-h-${key}`} className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ac-border px-5 py-4">
          <div className="min-w-0">
            <h3 id={`passport-h-${key}`} className="text-[15px] font-semibold text-ac-fg">
              Passport
            </h3>
            <p className="text-[13px] text-ac-muted">Needed for client travel and visa processing. Visible to the person and HR.</p>
          </div>
          {v.canEdit && (
            <button type="button" className={buttonClass} onClick={() => (setMessage(null), setDialog({ kind: "passport" }))}>
              {p ? "Change passport" : (
                <>
                  <Plus aria-hidden="true" className="size-4" />
                  Add passport
                </>
              )}
            </button>
          )}
        </div>
        {!p ? (
          <p className="px-5 py-4 text-[13px] text-ac-muted">No passport on file.</p>
        ) : (
          <div className="grid gap-3 px-5 py-4">
            <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
              <Row label="Passport number">
                <span className="font-mono">{p.numberMasked}</span>
              </Row>
              <Row label="Name as on passport">{p.nameOnPassport}</Row>
              <Row label="Place of issue">{p.placeOfIssue}</Row>
              <Row label="Date of issue">{formatDate(p.issuedOn)}</Row>
              <Row label="Valid until">
                <span className="inline-flex flex-wrap items-center gap-2">
                  {formatDate(p.expiresOn)}
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS_TONE[p.status])}>{STATUS_LABEL[p.status] ?? p.status}</span>
                </span>
              </Row>
              <Row label="ECR status">{ecrLabel(p.ecrStatus) ?? "Not given"}</Row>
            </dl>
            <p className="text-[12px] text-ac-muted">
              {[p.documentId ? "Scan attached" : "No scan attached", p.verifiedBy ? `Verified by ${p.verifiedBy}` : "Not verified yet"].join(" · ")}
            </p>
            <div className="flex flex-wrap gap-2">
              {v.canVerify && !p.verifiedBy && (
                <button type="button" className={smallButton} onClick={() => void act(() => verifyPassport(api, employeeId), "Passport verified.", "This passport is already verified.")}>
                  Verify passport
                </button>
              )}
              {v.canReveal && (
                <button type="button" className={smallButton} onClick={() => (setMessage(null), setDialog({ kind: "reveal" }))}>
                  Reveal number
                </button>
              )}
              {v.canEdit && (
                <button type="button" className={smallButton} onClick={() => void act(() => removePassport(api, scope, p), "Passport removed.", "")}>
                  <Trash2 aria-hidden="true" className="size-3.5" />
                  Remove passport
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby={`visas-h-${key}`} className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ac-border px-5 py-4">
          <div className="min-w-0">
            <h3 id={`visas-h-${key}`} className="text-[15px] font-semibold text-ac-fg">
              Visas
            </h3>
            <p className="text-[13px] text-ac-muted">Expiry reminders are sent {v.reminderDays} days ahead.</p>
          </div>
          {v.canEdit && (
            <button type="button" className={buttonClass} onClick={() => (setMessage(null), setDialog({ kind: "visa", visa: null }))}>
              <Plus aria-hidden="true" className="size-4" />
              Add visa
            </button>
          )}
        </div>
        {v.visas.length === 0 ? (
          <p className="px-5 py-4 text-[13px] text-ac-muted">No visas listed.</p>
        ) : (
          <ul className="divide-y divide-ac-border">
            {v.visas.map((x) => (
              <li key={x.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-ac-fg [overflow-wrap:anywhere]">
                    {x.country} · {x.visaType}
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS_TONE[x.status])}>{STATUS_LABEL[x.status] ?? x.status}</span>
                  </p>
                  <p className="mt-0.5 text-[12px] text-ac-muted">
                    {[`Valid ${formatDate(x.validFrom)} to ${formatDate(x.validUntil)}`, entriesLabel(x.entries), x.documentId ? "Copy attached" : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {v.canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={smallButton} aria-label={`Change ${x.country} · ${x.visaType}`} onClick={() => (setMessage(null), setDialog({ kind: "visa", visa: x }))}>
                      Change
                    </button>
                    <button
                      type="button"
                      className={smallButton}
                      aria-label={`Remove ${x.country} · ${x.visaType}`}
                      onClick={() => void act(() => removeVisa(api, scope, x), `${x.country} visa removed.`, "")}
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                      Remove
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {dialog?.kind === "passport" && (
        <PassportDialog api={api} scope={scope} passport={p} onClose={() => setDialog(null)} onSaved={(next) => done(scope.kind === "me" ? "Passport saved. HR verifies it." : "Passport saved.", next)} />
      )}
      {dialog?.kind === "visa" && (
        <VisaDialog api={api} scope={scope} visa={dialog.visa} onClose={() => setDialog(null)} onSaved={(next, c) => done(dialog.visa ? `${c} visa saved.` : `${c} visa added.`, next)} />
      )}
      {dialog?.kind === "reveal" && <RevealDialog api={api} employeeId={employeeId} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-[12px] text-ac-muted">{label}</dt>
      <dd className="text-ac-fg [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function PassportDialog({
  api,
  scope,
  passport,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  scope: TravelScope;
  passport: Passport | null | undefined;
  onClose: () => void;
  onSaved: (next: TravelView) => void;
}) {
  const docs = useOwnDocuments(api, scope);
  const [number, setNumber] = useState("");
  const [name, setName] = useState(passport?.nameOnPassport ?? "");
  const [place, setPlace] = useState(passport?.placeOfIssue ?? "");
  const [issuedOn, setIssuedOn] = useState(passport?.issuedOn ?? "");
  const [expiresOn, setExpiresOn] = useState(passport?.expiresOn ?? "");
  const [ecr, setEcr] = useState(passport?.ecrStatus ?? "");
  const [documentId, setDocumentId] = useState(passport?.documentId ?? "");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: Record<string, string | undefined> = {};
    if (!passport || number.trim()) e.number = passportNumberError(number);
    if (!name.trim()) e.name = "Enter the name as on the passport.";
    if (!place.trim()) e.place = "Enter the place of issue.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(issuedOn)) e.issuedOn = "Choose the date of issue.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) e.expiresOn = "Choose the date it is valid until.";
    else if (issuedOn && expiresOn <= issuedOn) e.expiresOn = "The passport is valid until a day after its issue date.";
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    setProblem(null);
    const body = {
      number: number.trim() ? number.trim().toUpperCase() : null,
      nameOnPassport: name.trim(),
      placeOfIssue: place.trim(),
      issuedOn,
      expiresOn,
      ecrStatus: ecr || null,
      documentId: documentId || null,
    };
    const r = await savePassport(api, scope, passport?.version ?? 0, body);
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const f = r.fields;
      if (f.number) return setErrors({ number: "Enter the passport number: 6 to 12 letters and digits." });
      if (f.issuedOn) return setErrors({ issuedOn: "Enter a date of issue on or before today." });
      if (f.expiresOn) return setErrors({ expiresOn: "The passport is valid until a day after its issue date." });
      if (f.documentId) return setErrors({ documentId: "Choose one of the person's own documents." });
    }
    if (r.kind === "stale") return setProblem("The passport changed meanwhile. Close and open it again.");
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Passport details"
      description="Attach the first and last pages from Documents so HR can verify them. Any change clears HR's verification."
      submitLabel="Save"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField
        label="Passport number"
        value={number}
        error={errors.number}
        maxLength={12}
        autoComplete="off"
        placeholder={passport ? `Leave empty to keep ${passport.numberMasked}` : undefined}
        onChange={(e) => setNumber(e.target.value)}
      />
      <TextField label="Name as on passport" value={name} error={errors.name} maxLength={120} onChange={(e) => setName(e.target.value)} />
      <TextField label="Place of issue" value={place} error={errors.place} maxLength={80} onChange={(e) => setPlace(e.target.value)} />
      <TextField label="Date of issue" type="date" value={issuedOn} error={errors.issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
      <TextField label="Valid until" type="date" value={expiresOn} error={errors.expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
      <SelectField label="ECR status (optional)" value={ecr} onChange={(e) => setEcr(e.target.value)} options={ECR} />
      <SelectField
        label="Scan (optional)"
        value={documentId}
        error={errors.documentId}
        hint="One of the documents already in Documents."
        onChange={(e) => setDocumentId(e.target.value)}
        options={[{ value: "", label: "No scan attached" }, ...docs]}
      />
    </FormDialog>
  );
}

function VisaDialog({
  api,
  scope,
  visa,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  scope: TravelScope;
  visa: Visa | null;
  onClose: () => void;
  onSaved: (next: TravelView, country: string) => void;
}) {
  const docs = useOwnDocuments(api, scope);
  const [country, setCountry] = useState(visa?.country ?? "");
  const [kind, setKind] = useState(visa?.visaType ?? "");
  const [from, setFrom] = useState(visa?.validFrom ?? "");
  const [until, setUntil] = useState(visa?.validUntil ?? "");
  const [entries, setEntries] = useState(visa?.entries ?? "single");
  const [documentId, setDocumentId] = useState(visa?.documentId ?? "");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: Record<string, string | undefined> = {};
    if (!country.trim()) e.country = "Enter the country.";
    if (!kind.trim()) e.kind = "Enter the visa type.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) e.from = "Choose the first valid day.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) e.until = "Choose the last valid day.";
    else if (from && until < from) e.until = "The visa ends on or after the day it starts.";
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    setProblem(null);
    const body = { country: country.trim(), visaType: kind.trim(), validFrom: from, validUntil: until, entries, documentId: documentId || null };
    const r = visa ? await updateVisa(api, scope, visa, body) : await addVisa(api, scope, body);
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data, body.country);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      if (r.fields.validUntil) return setErrors({ until: "The visa ends on or after the day it starts." });
      if (r.fields.documentId) return setErrors({ documentId: "Choose one of the person's own documents." });
    }
    if (r.kind === "stale") return setProblem("This visa changed meanwhile. Close and open it again.");
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={visa ? `Change the ${visa.country} visa` : "Add a visa"}
      description="Used for client trips. Attach a copy from Documents if you have one."
      submitLabel={visa ? "Save visa" : "Add visa"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      {/* D-56: the company's country and visa type lists as suggestions; free text still allowed. */}
      <SuggestField api={api} listKey="countries" label="Country" value={country} error={errors.country} maxLength={80} onChange={(e) => setCountry(e.target.value)} />
      <SuggestField
        api={api}
        listKey="visa_types"
        label="Visa type"
        value={kind}
        error={errors.kind}
        maxLength={80}
        placeholder="e.g. B1/B2"
        onChange={(e) => setKind(e.target.value)}
      />
      <TextField label="Valid from" type="date" value={from} error={errors.from} onChange={(e) => setFrom(e.target.value)} />
      <TextField label="Valid until" type="date" value={until} error={errors.until} onChange={(e) => setUntil(e.target.value)} />
      <SelectField label="Entries" value={entries} onChange={(e) => setEntries(e.target.value)} options={ENTRIES} />
      <SelectField
        label="Copy (optional)"
        value={documentId}
        error={errors.documentId}
        hint="One of the documents already in Documents."
        onChange={(e) => setDocumentId(e.target.value)}
        options={[{ value: "", label: "No copy attached" }, ...docs]}
      />
    </FormDialog>
  );
}

function RevealDialog({ api, employeeId, onClose }: { api: ApiClient; employeeId: string; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [number, setNumber] = useState<string | null>(null);

  async function submit() {
    if (number) return onClose();
    const r0 = reason.trim();
    if (r0.length < 3) return setError("Say why you need the full number (3 to 200 characters).");
    setError(undefined);
    setBusy(true);
    setProblem(null);
    const r = await revealPassport(api, employeeId, r0);
    setBusy(false);
    if (r.kind === "ok") return setNumber(r.data.number);
    if (r.kind === "signed_out") return goToSignIn();
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Reveal the passport number"
      description="The audit log keeps who revealed it and why."
      submitLabel={number ? "Done" : "Reveal"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      {number ? (
        <p className="rounded-lg bg-ac-surface-2 px-4 py-3 font-mono text-[15px] text-ac-fg">{number}</p>
      ) : (
        <TextField label="Reason" value={reason} error={error} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      )}
    </FormDialog>
  );
}
