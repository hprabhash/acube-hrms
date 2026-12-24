"use client";
// Education and previous employment (HR-016, IMP-383; Profile.dc.html "Education"). HR-owned
// (IMP-142): on HR's profile › Education tab, HR managing the person's records adds, changes and
// removes them (the server's canEdit); records viewers read them. On My profile › Education the
// person reads their own and asks HR to change them, which files a help desk ticket naming the
// section and no values. The design's "Total experience" adds the previous employment to the
// service here, overlaps counted once (the server's sums).
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Lock, Plus, Trash2 } from "lucide-react";
import { ErrorState, FormDialog, LoadingRows, TextField, buttonClass, cardClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { raiseTicket } from "@/features/helpdesk/helpdesk-client";
import {
  addPreviousJob,
  addQualification,
  experienceLabel,
  getEducation,
  jobName,
  monthYear,
  removePreviousJob,
  removeQualification,
  updatePreviousJob,
  updateQualification,
  type EducationScope,
  type EducationView,
  type PreviousEmployment,
  type Qualification,
} from "./education-client";

export { experienceLabel } from "./education-client";

const smallButton =
  "inline-flex h-[26px] items-center gap-1 rounded-[6px] bg-ac-surface-2 px-2 text-[12px] font-semibold text-ac-link hover:bg-ac-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ac-focus";

type Dialog = { kind: "qual"; q: Qualification | null } | { kind: "job"; j: PreviousEmployment | null } | { kind: "ask" } | null;
type Result = Awaited<ReturnType<typeof getEducation>>;

/** The Education tab: qualifications and previous employment, with the changes the caller may make. */
export function EducationPanel({ api, scope }: { api: ApiClient; scope: EducationScope }) {
  const key = scope.kind === "me" ? "me" : scope.employeeId;
  const [state, reload] = useLoad(() => getEducation(api, scope), [api, key]);
  const [fresh, setFresh] = useState<EducationView | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const v = fresh ?? (state.kind === "ok" ? state.data : null);

  const done = (text: string, next?: EducationView) => {
    setDialog(null);
    setProblem(null);
    setMessage(text);
    if (next) setFresh(next);
  };
  async function act(run: () => Promise<Result>, text: string) {
    setMessage(null);
    setProblem(null);
    const r = await run();
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return done(text, r.data);
    if (r.kind === "stale" || r.kind === "not_found") {
      setFresh(null);
      reload();
      return setProblem("This changed meanwhile. The latest is shown; try again.");
    }
    setProblem(failMessage(r));
  }

  if (state.kind === "loading" && !v) return <LoadingRows rows={4} label="Loading education" />;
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
      {scope.kind === "me" && (
        <div className={cn(cardClass, "flex min-w-0 flex-wrap items-start justify-between gap-3 px-5 py-4")}>
          <p className="inline-flex min-w-0 items-start gap-1.5 text-[13px] text-ac-muted">
            <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            Only HR changes these. To correct one, ask HR: they get a help desk ticket and contact you for the details.
          </p>
          <button type="button" className={buttonClass} onClick={() => (setMessage(null), setDialog({ kind: "ask" }))}>
            Ask HR to change
          </button>
        </div>
      )}
      <section aria-labelledby={`edu-h-${key}`} className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ac-border px-5 py-4">
          <h3 id={`edu-h-${key}`} className="text-[15px] font-semibold text-ac-fg">
            Education
          </h3>
          {v.canEdit && (
            <button type="button" className={buttonClass} onClick={() => (setMessage(null), setDialog({ kind: "qual", q: null }))}>
              <Plus aria-hidden="true" className="size-4" />
              Add qualification
            </button>
          )}
        </div>
        {v.qualifications.length === 0 ? (
          <p className="px-5 py-4 text-[13px] text-ac-muted">No education recorded.</p>
        ) : (
          <ul className="divide-y divide-ac-border">
            {v.qualifications.map((q) => (
              <li key={q.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-ac-fg [overflow-wrap:anywhere]">{q.qualification}</p>
                  <p className="mt-0.5 text-[12px] text-ac-muted [overflow-wrap:anywhere]">
                    {[q.institution, q.place, q.yearCompleted != null ? String(q.yearCompleted) : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {v.canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={smallButton} aria-label={`Change ${q.qualification}`} onClick={() => (setMessage(null), setDialog({ kind: "qual", q }))}>
                      Change
                    </button>
                    <button
                      type="button"
                      className={smallButton}
                      aria-label={`Remove ${q.qualification}`}
                      onClick={() => void act(() => removeQualification(api, employeeId, q), `${q.qualification} removed.`)}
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

      <section aria-labelledby={`jobs-h-${key}`} className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ac-border px-5 py-4">
          <h3 id={`jobs-h-${key}`} className="text-[15px] font-semibold text-ac-fg">
            Previous employment
          </h3>
          {v.canEdit && (
            <button type="button" className={buttonClass} onClick={() => (setMessage(null), setDialog({ kind: "job", j: null }))}>
              <Plus aria-hidden="true" className="size-4" />
              Add previous employment
            </button>
          )}
        </div>
        {v.previousEmployment.length === 0 ? (
          <p className="px-5 py-4 text-[13px] text-ac-muted">No previous employment recorded.</p>
        ) : (
          <ul className="divide-y divide-ac-border">
            {v.previousEmployment.map((j) => (
              <li key={j.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                <div className="grid min-w-0 gap-0.5">
                  <p className="text-[13px] font-semibold text-ac-fg [overflow-wrap:anywhere]">{j.designation}</p>
                  <p className="text-[12px] text-ac-muted [overflow-wrap:anywhere]">
                    {`${[j.employer, j.city].filter(Boolean).join(", ")} · ${monthYear(j.startedOn)} – ${monthYear(j.endedOn)}`}
                  </p>
                  <dl className="mt-1 grid gap-0.5 text-[12px] [overflow-wrap:anywhere]">
                    {(
                      [
                        ["Company address", j.address],
                        ["Nature of duty", j.duty],
                        ["Reason for leaving", j.reasonForLeaving],
                      ] as const
                    )
                      .filter(([, value]) => value)
                      .map(([label, value]) => (
                        <div key={label} className="flex flex-wrap gap-x-2">
                          <dt className="text-ac-muted">{label}</dt>
                          <dd className="text-ac-fg">{value}</dd>
                        </div>
                      ))}
                  </dl>
                </div>
                {v.canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={smallButton} aria-label={`Change ${jobName(j)}`} onClick={() => (setMessage(null), setDialog({ kind: "job", j }))}>
                      Change
                    </button>
                    <button
                      type="button"
                      className={smallButton}
                      aria-label={`Remove ${jobName(j)}`}
                      onClick={() => void act(() => removePreviousJob(api, employeeId, j), `${jobName(j)} removed.`)}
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
        <dl className="grid gap-1 border-t border-ac-border px-5 py-3 text-[13px] sm:grid-cols-2">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-ac-muted">Previous experience</dt>
            <dd className="font-semibold text-ac-fg">{experienceLabel(v.previousExperienceMonths)}</dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-ac-muted">Total experience</dt>
            <dd className="font-semibold text-ac-fg">{experienceLabel(v.totalExperienceMonths)}</dd>
          </div>
        </dl>
      </section>
      {dialog?.kind === "qual" && (
        <QualificationDialog
          api={api}
          employeeId={employeeId}
          q={dialog.q}
          onClose={() => setDialog(null)}
          onSaved={(next, name) => done(dialog.q ? `${name} saved.` : `${name} added.`, next)}
        />
      )}
      {dialog?.kind === "job" && (
        <JobDialog api={api} employeeId={employeeId} j={dialog.j} onClose={() => setDialog(null)} onSaved={(next, name) => done(dialog.j ? `${name} saved.` : `${name} added.`, next)} />
      )}
      {dialog?.kind === "ask" && <AskHrDialog api={api} onClose={() => setDialog(null)} onSent={(text) => done(text)} />}
    </div>
  );
}

function failed(r: Result, setProblem: (p: string) => void, what: string) {
  if (r.kind === "ok") return;
  if (r.kind === "signed_out") return goToSignIn();
  if (r.kind === "stale") return setProblem(`This ${what} changed meanwhile. Close and open it again.`);
  setProblem(failMessage(r));
}

function QualificationDialog({
  api,
  employeeId,
  q,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  employeeId: string;
  q: Qualification | null;
  onClose: () => void;
  onSaved: (next: EducationView, name: string) => void;
}) {
  const [qualification, setQualification] = useState(q?.qualification ?? "");
  const [institution, setInstitution] = useState(q?.institution ?? "");
  const [place, setPlace] = useState(q?.place ?? "");
  const [year, setYear] = useState(q?.yearCompleted != null ? String(q.yearCompleted) : "");
  const [errors, setErrors] = useState<{ qualification?: string; institution?: string; year?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: typeof errors = {};
    if (!qualification.trim()) e.qualification = "Enter the qualification.";
    if (!institution.trim()) e.institution = "Enter the institution.";
    if (year.trim() && !/^(19[5-9]\d|2\d{3})$/.test(year.trim())) e.year = "Enter a year such as 2015.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const body = { qualification: qualification.trim(), institution: institution.trim(), place: place.trim() || null, yearCompleted: year.trim() ? Number(year) : null };
    const r = q ? await updateQualification(api, employeeId, q, body) : await addQualification(api, employeeId, body);
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data, body.qualification);
    if (r.kind === "invalid" && r.fields["yearCompleted"]) return setErrors({ year: "Enter a year from 1950 to this year." });
    failed(r, setProblem, "qualification");
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={q ? `Change ${q.qualification}` : "Add a qualification"}
      submitLabel={q ? "Save" : "Add qualification"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Qualification" value={qualification} error={errors.qualification} maxLength={120} onChange={(e) => setQualification(e.target.value)} />
      <TextField label="Institution" value={institution} error={errors.institution} maxLength={150} onChange={(e) => setInstitution(e.target.value)} />
      <TextField label="Place (optional)" value={place} maxLength={80} onChange={(e) => setPlace(e.target.value)} />
      <TextField label="Year completed (optional)" inputMode="numeric" value={year} error={errors.year} maxLength={4} onChange={(e) => setYear(e.target.value)} />
    </FormDialog>
  );
}

function JobDialog({
  api,
  employeeId,
  j,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  employeeId: string;
  j: PreviousEmployment | null;
  onClose: () => void;
  onSaved: (next: EducationView, name: string) => void;
}) {
  const [f, setF] = useState({
    designation: j?.designation ?? "",
    employer: j?.employer ?? "",
    city: j?.city ?? "",
    address: j?.address ?? "",
    startedOn: j?.startedOn ?? "",
    endedOn: j?.endedOn ?? "",
    duty: j?.duty ?? "",
    reasonForLeaving: j?.reasonForLeaving ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof f, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit() {
    const e: typeof errors = {};
    if (!f.designation.trim()) e.designation = "Enter the designation.";
    if (!f.employer.trim()) e.employer = "Enter the employer.";
    if (!f.startedOn) e.startedOn = "Enter the date joined.";
    if (!f.endedOn) e.endedOn = "Enter the date left.";
    else if (f.startedOn && f.endedOn < f.startedOn) e.endedOn = "The date left is on or after the date joined.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const opt = (s: string) => s.trim() || null;
    const body = {
      designation: f.designation.trim(),
      employer: f.employer.trim(),
      city: opt(f.city),
      address: opt(f.address),
      startedOn: f.startedOn,
      endedOn: f.endedOn,
      duty: opt(f.duty),
      reasonForLeaving: opt(f.reasonForLeaving),
    };
    const r = j ? await updatePreviousJob(api, employeeId, j, body) : await addPreviousJob(api, employeeId, body);
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data, jobName(body));
    if (r.kind === "invalid" && r.fields["startedOn"]) return setErrors({ startedOn: "Enter a date joined on or before today." });
    if (r.kind === "invalid" && r.fields["endedOn"]) return setErrors({ endedOn: "The date left is on or after the date joined, and not after today." });
    failed(r, setProblem, "employment");
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={j ? `Change ${jobName(j)}` : "Add a previous employment"}
      submitLabel={j ? "Save" : "Add previous employment"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Designation" value={f.designation} error={errors.designation} maxLength={120} onChange={set("designation")} />
      <TextField label="Employer" value={f.employer} error={errors.employer} maxLength={150} onChange={set("employer")} />
      <TextField label="City (optional)" value={f.city} maxLength={80} onChange={set("city")} />
      <TextField label="Company address (optional)" value={f.address} maxLength={300} onChange={set("address")} />
      <TextField label="Joined on" type="date" value={f.startedOn} error={errors.startedOn} onChange={set("startedOn")} />
      <TextField label="Left on" type="date" value={f.endedOn} error={errors.endedOn} onChange={set("endedOn")} />
      <TextField label="Nature of duty (optional)" value={f.duty} maxLength={500} onChange={set("duty")} />
      <TextField label="Reason for leaving (optional)" value={f.reasonForLeaving} maxLength={300} onChange={set("reasonForLeaving")} />
    </FormDialog>
  );
}

function AskHrDialog({ api, onClose, onSent }: { api: ApiClient; onClose: () => void; onSent: (text: string) => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    setProblem(null);
    const r = await raiseTicket(api, {
      category: "hr",
      priority: "normal",
      subject: "Profile change: Education or previous employment",
      details: "Please change my education or previous employment on my employee record.",
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      const number = (r.data as { number?: string }).number;
      return onSent(`Request sent. HR will pick it up in the help desk${number ? ` as ${number}` : ""}.`);
    }
    setProblem(failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Ask HR to change"
      description="HR gets a help desk ticket naming your education or previous employment, and contacts you for the details. No values are sent."
      submitLabel="Send to HR"
      busy={busy}
      problem={problem}
      onSubmit={() => void send()}
    >
      <p className="text-[13px] text-ac-muted">Your education and previous employment are kept by HR.</p>
    </FormDialog>
  );
}
