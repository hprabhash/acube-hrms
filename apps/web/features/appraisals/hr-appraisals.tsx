"use client";
// Appraisals, HR's view (IMP-183; owner decision 2026-12-16 item 23; PERF-001; Appraisals.dc.html's
// HR "Cycle progress" with the count at each stage, without its calibration, increments and budgets,
// which the owner dropped). HR with appraisals.manage for all branches opens a cycle (prefilled from
// the settings), changes an open cycle's dates and closes it; HR covering the employees sees each
// cycle's appraisals, reads one (audited), changes the appraiser before the rating and signs rated
// ones off. A cycle keeps the scale it opened with. No pay effect.
import { useId, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import type { ApiClient } from "@acube/api-client";
import { ArrowLeft, CalendarCog, CalendarPlus, Check, CircleCheck, Clock, Lock, Mail, PenLine, Settings, UserPlus, Users } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  PageHeader,
  StatusPill,
  TabCount,
  TabIcon,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
  tabClass,
  tabStripClass,
} from "@/components/app/kit";
import { HkKpi, KpiStrip } from "@/features/helpdesk/helpdesk-parts";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { dayLabel, lockLine } from "@/features/policy-settings/policy-settings-logic";
import {
  addDays,
  addPerson,
  daysBetween,
  departmentRows,
  doneCounts,
  percent,
  stageCells,
  changeAppraiser,
  closeCycle,
  cycleDateErrors,
  getCycle,
  getHrAppraisal,
  getSettings,
  listCycles,
  openCycle,
  reasonError,
  remindCycle,
  removePerson,
  signOff,
  stagePill,
  updateCycle,
  type AppraisalCycle,
  type AppraisalCycleDetail,
  type AppraisalRow,
  type AppraisalSettings,
  type AppraisalStageCounts,
  type CycleDates,
  type DepartmentRow,
} from "./appraisals-client";
import { PersonPicker, personLabel } from "@/features/employees/person-picker";
import { ListExportButton } from "@/features/files/list-export";
import { AppraisalContent, Problem, StageSteps, StageStrip, refusal } from "./appraisal-parts";

/** The org admin's lock on the appraisals area, as one line, or undefined. */
function useAppraisalsLock(api: ApiClient) {
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const lock = area.kind === "ok" ? area.data.data.find((x) => x.area === "appraisals")?.lock : undefined;
  return lock ? lockLine(lock) : undefined;
}

function LockNote({ line }: { line: string }) {
  return (
    <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
      <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {line}. Cycles cannot be opened, changed or closed until an org admin unlocks the appraisals in Admin › Policy settings.
    </p>
  );
}

/**
 * "Cycle progress" as the design's funnel (`.ap-fun` / `.ap-fr` L1471-1477, CSS L897-903): a row per
 * step with a numbered 30px chip in the step's colour, "n of N · %", an 8px bar and the due line.
 */
function Funnel({ cycle: c, counts, today }: { cycle: AppraisalCycle; counts: AppraisalStageCounts; today: string }) {
  const done = doneCounts(counts);
  const due = (d: string | null) => (d ? (today && d < today && c.status === "open" ? [`Was due ${dayLabel(d)}`, "text-ac-warning"] : [`Due ${dayLabel(d)}`, "text-ac-muted"]) : ["No due date", "text-ac-muted"]);
  const rows: { t: string; n: number; fill: string; chip: string; due: string[] }[] = [
    ...(c.selfReviewEnabled ? [{ t: "Self-review submitted", n: done.selfReviews, fill: "bg-ac-c2", chip: "bg-ac-c2/15 text-ac-fg", due: due(c.selfReviewDue) }] : []),
    { t: "Manager rated", n: done.ratings, fill: "bg-ac-c3", chip: "bg-ac-c3/15 text-ac-fg", due: due(c.managerReviewDue) },
    { t: "Signed off by HR", n: counts.signedOff, fill: "bg-ac-success", chip: "bg-ac-success-soft text-ac-success", due: due(null) },
  ];
  return (
    <ol aria-label="Steps" className="flex flex-col">
      {rows.map((f, i) => {
        const pct = percent(f.n, counts.total);
        return (
          <li key={f.t} className="flex items-start gap-3 border-t border-ac-border px-[18px] py-[13px] first:border-t-0">
            <span aria-hidden="true" className={cn("grid size-[30px] shrink-0 place-items-center rounded-[9px] text-[12px] font-bold", f.chip)}>
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="mb-1.5 flex justify-between gap-2 text-[13px]">
                <b className="font-semibold text-ac-fg">{f.t}</b>
                <span className="text-[12px] text-ac-fg-2 tabular-nums">{`${f.n} of ${counts.total} · ${pct}%`}</span>
              </div>
              <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-ac-surface-2">
                <span className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full rounded-full", f.fill)} style={{ width: `${pct}%` }} />
              </span>
              <span className={cn("mt-[5px] block text-[11.5px]", f.due[1])}>{f.due[0]}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Initials of a department for its chip (C.ent L2764). */
const deptInitials = (name: string) =>
  name
    .replace(/&/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .join("")
    .slice(0, 2);

/** A meter cell (C.meter): "n of N" with the per cent and a 5px bar. */
function Meter({ n, of, fill, warn }: { n: number; of: number; fill: string; warn?: boolean }) {
  const pct = percent(n, of);
  return (
    <span className="block min-w-0">
      <span className="flex items-baseline justify-between gap-2">
        <span className={cn("text-[13px] font-semibold tabular-nums", warn ? "text-ac-warning" : "text-ac-fg")}>{`${n} of ${of}`}</span>
        <span className="text-[11.5px] text-ac-muted tabular-nums">{`${pct}%`}</span>
      </span>
      <span aria-hidden="true" className="mt-1.5 block h-[5px] overflow-hidden rounded-[3px] bg-ac-surface-2">
        <span className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full rounded-[3px]", warn ? "bg-ac-warning" : fill)} style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}

/**
 * The Departments tab (L1484-1781, script L2764): each department's eligible people, self-review and
 * manager-review meters and its status, from the appraisals HR covers, by the department held at
 * the period's end (KL-169). "Behind" is the design's own mark, under half done (L2764). Remind
 * (L2768; D-80 (7)) tells the department's people whose self-review waits, else the appraisers of
 * those whose rating waits, each once a day.
 */
function Departments({ rows, selfReview, open, onRemind }: { rows: DepartmentRow[]; selfReview: boolean; open: boolean; onRemind?: (d: DepartmentRow) => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  if (rows.length === 0) return <p className="px-5 py-6 text-[13px] text-ac-fg-2">Nobody you cover is in this cycle.</p>;
  const th = "px-3 py-2.5 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase";
  return (
    <div role="region" aria-label="Departments table" tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
      <table className="w-full min-w-[720px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-ac-border bg-ac-surface-2">
            <th scope="col" className={cn(th, "pl-5")}>
              Department
            </th>
            <th scope="col" className={cn(th, "text-right")}>
              Eligible
            </th>
            {selfReview && (
              <th scope="col" className={th}>
                Self-reviews
              </th>
            )}
            <th scope="col" className={th}>
              Manager reviews
            </th>
            <th scope="col" className={cn(th, onRemind ? "" : "pr-5")}>
              Status
            </th>
            {onRemind && (
              <th scope="col" className={cn(th, "pr-5")}>
                <span className="sr-only">Reminder</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((d, i) => {
            const share = percent(selfReview ? d.selfReviews : d.ratings, d.eligible);
            const behind = open && share < 50;
            const tone = ["bg-ac-info-soft text-ac-info", "bg-ac-primary-soft text-ac-primary-soft-fg", "bg-ac-success-soft text-ac-success", "bg-ac-warning-soft text-ac-warning"][i % 4];
            const toGo = selfReview ? d.eligible - d.selfReviews : d.eligible - d.ratings;
            return (
              <tr key={d.department} className="border-b border-ac-border last:border-0">
                <th scope="row" className="py-2.5 pr-3 pl-5 text-left font-normal">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span aria-hidden="true" className={cn("grid size-[30px] shrink-0 place-items-center rounded-[8px] text-[11px] font-bold", tone)}>
                      {deptInitials(d.department)}
                    </span>
                    <span className="grid min-w-0">
                      <span className="truncate font-medium text-ac-fg">{d.department}</span>
                      <span className="truncate text-[12px] text-ac-muted">{`${toGo} ${selfReview ? (toGo === 1 ? "self-review" : "self-reviews") : toGo === 1 ? "rating" : "ratings"} to go`}</span>
                    </span>
                  </span>
                </th>
                <td className="px-3 py-2.5 text-right text-ac-fg tabular-nums">{d.eligible}</td>
                {selfReview && (
                  <td className="px-3 py-2.5">
                    <Meter n={d.selfReviews} of={d.eligible} fill="bg-ac-c2" warn={behind} />
                  </td>
                )}
                <td className="px-3 py-2.5">
                  <Meter n={d.ratings} of={d.eligible} fill="bg-ac-c3" />
                </td>
                <td className="py-2.5 pr-5 pl-3">
                  <span className={cn("inline-flex h-[22px] items-center rounded px-2 text-[12px] font-medium whitespace-nowrap", !open ? "bg-ac-surface-2 text-ac-fg-2" : behind ? "bg-ac-warning-soft text-ac-warning" : "bg-ac-success-soft text-ac-success")}>
                    {!open ? "Closed" : behind ? "Behind" : "On track"}
                  </span>
                  {open && <span className="mt-0.5 block text-[11.5px] text-ac-muted">{behind ? "Below half done" : "Half or more done"}</span>}
                </td>
                {onRemind && (
                  <td className="py-2.5 pr-5 text-right">
                    {(d.waitingSelf.length > 0 || d.waitingRating.length > 0) && (
                      <button
                        type="button"
                        className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
                        aria-label={`Remind ${d.department}`}
                        disabled={busy !== null}
                        onClick={() => {
                          setBusy(d.department);
                          void onRemind(d).finally(() => setBusy(null));
                        }}
                      >
                        <Busy busy={busy === d.department} label="Reminding…" icon={Mail}>
                          Remind
                        </Busy>
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

type DateForm = CycleDates & { year: string };

/** Open a cycle, or change an open one's dates. */
function CycleDialog({
  api,
  existing,
  start,
  selfReview,
  onOpenChange,
  onSaved,
}: {
  api: ApiClient;
  existing?: AppraisalCycle;
  start: DateForm;
  selfReview: boolean;
  onOpenChange: (o: boolean) => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState<DateForm>(start);
  const [errors, setErrors] = useState<Partial<Record<keyof DateForm, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: Partial<Record<keyof DateForm, string>> = cycleDateErrors(f, selfReview);
    if (!existing && !/^\d{4}$/.test(f.year)) e.year = "Enter a year such as 2026.";
    else if (!existing && (Number(f.year) < 2000 || Number(f.year) > 2100)) e.year = "Choose a year from 2000 to 2100.";
    setErrors(e);
    setProblem(null);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    const dates = { periodStart: f.periodStart, periodEnd: f.periodEnd, selfReviewDue: selfReview ? f.selfReviewDue : null, managerReviewDue: f.managerReviewDue };
    const r = existing ? await updateCycle(api, existing.id, existing.version, dates) : await openCycle(api, { year: Number(f.year), ...dates });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved();
    if (r.kind === "conflict" && r.code === "year_taken") return setErrors({ year: "This year already has an appraisal cycle." });
    if (r.kind === "invalid")
      return setErrors({
        periodEnd: r.fields.periodEnd ? "End the period on or after its start, within two years." : undefined,
        selfReviewDue: r.fields.selfReviewDue ? "Choose when self-reviews are due." : undefined,
        managerReviewDue: r.fields.managerReviewDue ? "Make ratings due on or after the self-reviews." : undefined,
        year: r.fields.year ? "Choose a year from 2000 to 2100." : undefined,
      });
    setProblem(r.kind === "stale" ? "Someone else changed this cycle. Close and open it again." : refusal(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={existing ? `Change the dates of ${existing.year}` : "Open an appraisal cycle"}
      description={
        existing
          ? "The scale and whether it asks for self-reviews stay as the cycle opened."
          : `Everyone in post gets an appraisal with their manager as the appraiser, and is told in the app. ${selfReview ? "Each writes a self-review first." : "The settings ask for no self-review."}`
      }
      submitLabel={existing ? "Save dates" : "Open cycle"}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      {!existing && <TextField label="Year" inputMode="numeric" maxLength={4} value={f.year} disabled={busy} error={errors.year} onChange={(e) => setF({ ...f, year: e.target.value })} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Period from" type="date" value={f.periodStart} disabled={busy} error={errors.periodStart} onChange={(e) => setF({ ...f, periodStart: e.target.value })} />
        <TextField label="Period to" type="date" value={f.periodEnd} disabled={busy} error={errors.periodEnd} onChange={(e) => setF({ ...f, periodEnd: e.target.value })} />
        {selfReview && (
          <TextField label="Self-reviews due" type="date" value={f.selfReviewDue} disabled={busy} error={errors.selfReviewDue} onChange={(e) => setF({ ...f, selfReviewDue: e.target.value })} />
        )}
        <TextField label="Ratings due" type="date" value={f.managerReviewDue} disabled={busy} error={errors.managerReviewDue} onChange={(e) => setF({ ...f, managerReviewDue: e.target.value })} />
      </div>
    </FormDialog>
  );
}

/** HR's list of cycles. */
export function HrAppraisalCycles({ api, today }: { api: ApiClient; today: string }) {
  const [state, reload] = useLoad(() => listCycles(api), [api]);
  const manage = state.kind === "ok" && state.data.manageCycles;
  // Only all-branch HR opens cycles, so only they read the settings that prefill the form.
  const [settings] = useLoad((): Promise<Result<AppraisalSettings>> => (manage ? getSettings(api) : Promise.resolve({ kind: "not_found" })), [api, manage]);
  const lock = useAppraisalsLock(api);
  const [opening, setOpening] = useState(false);
  const s = settings.kind === "ok" ? settings.data : null;
  const open = state.kind === "ok" ? state.data.data.find((o) => o.cycle.status === "open") : undefined;
  const header = (
    <PageHeader
      title="Appraisals"
      description="A simple yearly appraisal: a self-review, the manager's rating with comments, and HR's sign-off. No goals and no effect on pay."
      actions={
        manage && (
          <>
            <Link href="/hr/appraisals/settings" className={buttonClass}>
              <Settings aria-hidden="true" className="size-4" />
              Settings
            </Link>
            <button type="button" className={primaryClass} disabled={!s || !!open || !!lock} onClick={() => setOpening(true)}>
              <CalendarPlus aria-hidden="true" className="size-4" />
              Open cycle
            </button>
          </>
        )
      }
    />
  );
  if (state.kind === "loading")
    return (
      <>
        {header}
        <LoadingRows rows={2} label="Loading appraisal cycles" />
      </>
    );
  if (state.kind !== "ok")
    return (
      <>
        {header}
        <ErrorState message={failMessage(state)} onRetry={reload} />
      </>
    );
  const cycles = state.data.data;
  const year = today.slice(0, 4);
  const selfDue = s ? addDays(today, s.selfReviewDays) : today;
  return (
    <>
      {header}
      {manage && lock && <LockNote line={lock} />}
      {manage && open && !lock && <p className="text-[13px] text-ac-fg-2">Close the {open.cycle.year} cycle before opening another.</p>}
      {cycles.length === 0 ? (
        <EmptyState title="No appraisal cycle yet">{manage ? "Open this year's cycle to start the appraisals." : "When HR opens a cycle, it appears here."}</EmptyState>
      ) : (
        <ul className="grid gap-3" aria-label="Appraisal cycles">
          {cycles.map(({ cycle: c, counts }) => (
            <li key={c.id}>
              <Link
                href={`/hr/appraisals/${c.id}`}
                className={cn(cardClass, "grid gap-3 px-5 py-4 outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50")}
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[15px] font-semibold text-ac-fg">Appraisal {c.year}</span>
                  <StatusPill status={c.status === "open" ? "active" : "closed"} label={c.status === "open" ? "Open" : "Closed"} />
                </span>
                <span className="text-[12px] text-ac-muted">
                  {dayLabel(c.periodStart)} to {dayLabel(c.periodEnd)}
                  {c.selfReviewDue ? ` · Self-reviews due ${dayLabel(c.selfReviewDue)}` : " · No self-review"} · Ratings due {dayLabel(c.managerReviewDue)} ·{" "}
                  {counts.signedOff} of {counts.total} complete
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {opening && s && (
        <CycleDialog
          api={api}
          selfReview={s.selfReviewEnabled}
          start={{
            year,
            periodStart: `${year}-01-01`,
            periodEnd: `${year}-12-31`,
            selfReviewDue: selfDue,
            managerReviewDue: addDays(s.selfReviewEnabled ? selfDue : today, s.managerReviewDays),
          }}
          onOpenChange={setOpening}
          onSaved={() => {
            setOpening(false);
            toasts.success({ title: "Cycle opened", description: "The cycle is open. Everyone in post has an appraisal and is told in the app." });
            reload();
          }}
        />
      )}
    </>
  );
}

/** HR's warning when the appraiser named has no active sign-in (KL-167). */
const cannotSignIn = (name: string) => `${name} cannot sign in yet, so they cannot rate until they can or you name someone else.`;

/** One appraisal for HR: the content (every reading is audited), the appraiser and the sign-off. */
function AppraisalDialog({
  api,
  row,
  others,
  onClose,
  onChanged,
}: {
  api: ApiClient;
  row: AppraisalRow;
  others: readonly AppraisalRow[];
  onClose: () => void;
  onChanged: (title: string, message: string) => void;
}) {
  const [state, reload] = useLoad(() => getHrAppraisal(api, row.id), [api, row.id]);
  const [appraiser, setAppraiser] = useState(row.appraiser?.employeeId ?? "");
  const [busy, setBusy] = useState<"sign" | "appraiser" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [appraiserError, setAppraiserError] = useState<string | undefined>();
  // The cycle's people stay listed (HR without the directory can still choose among them); the
  // directory search finds anyone in post HR covers (KL-167).
  const candidates = others
    .filter((o) => o.employee.employeeId !== row.employee.employeeId)
    .map((o) => ({ value: o.employee.employeeId, label: personLabel({ displayName: o.employee.name, employeeCode: o.employee.employeeCode }) }));

  async function sign() {
    setProblem(null);
    setBusy("sign");
    const r = await signOff(api, row.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(refusal(r));
    onChanged("Appraisal signed off", `${row.employee.name}'s appraisal is signed off. They can now see the rating.`);
  }

  async function saveAppraiser() {
    setProblem(null);
    if (!appraiser) return setAppraiserError("Choose the appraiser.");
    setAppraiserError(undefined);
    setBusy("appraiser");
    const r = await changeAppraiser(api, row.id, appraiser);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") return setAppraiserError("Choose someone in post other than the employee.");
    if (r.kind !== "ok") return setProblem(refusal(r));
    const who = r.data.appraiser?.name ?? "The new appraiser";
    onChanged("Appraiser changed", `${who} now appraises ${row.employee.name}.${r.data.appraiserCannotSignIn ? ` ${cannotSignIn(who)}` : ""}`);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogTitle>{row.employee.name}</DialogTitle>
        <DialogDescription>
          {row.employee.employeeCode}
          {row.employee.department ? ` · ${row.employee.department}` : ""}. Confidential: your reading is recorded in the audit log.
        </DialogDescription>
        {state.kind === "loading" ? (
          <LoadingRows rows={2} label="Loading the appraisal" />
        ) : state.kind !== "ok" ? (
          <ErrorState message={failMessage(state)} onRetry={reload} />
        ) : (
          <div className="grid gap-4">
            <StageSteps stage={state.data.stage} selfReview={state.data.cycle.selfReviewEnabled} />
            <AppraisalContent a={state.data} ratingHidden={state.data.stage === "hr_review" || state.data.stage === "signed_off" ? "Another HR person reads your own rating." : "Not rated yet."} />
            {problem && <Problem>{problem}</Problem>}
            {state.data.appraiserCannotSignIn && state.data.appraiser && (
              <p role="status" className="rounded-lg border border-ac-warning/40 bg-ac-warning/10 px-3 py-2 text-[13px] text-ac-fg">
                {cannotSignIn(state.data.appraiser.name)}
              </p>
            )}
            {state.data.canChangeAppraiser && (
              <div className="grid gap-2 rounded-lg border border-ac-border px-3 py-3">
                <PersonPicker
                  api={api}
                  label="Appraiser"
                  findLabel="Find the appraiser"
                  value={appraiser}
                  error={appraiserError}
                  emptyLabel="Choose the appraiser"
                  status="active"
                  accept={(p) => p.id !== row.employee.employeeId}
                  keep={candidates}
                  onChange={setAppraiser}
                />
                <p className="text-[12px] text-ac-muted">Someone in post other than the employee. They are told when the appraisal waits for them.</p>
                <div>
                  <button type="button" className={buttonClass} disabled={busy !== null || appraiser === (row.appraiser?.employeeId ?? "")} onClick={() => void saveAppraiser()}>
                    <Busy busy={busy === "appraiser"} label="Saving…">
                      Save appraiser
                    </Busy>
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={buttonClass} disabled={busy !== null} onClick={onClose}>
                Close
              </button>
              {state.data.canSignOff && (
                <button type="button" className={primaryClass} disabled={busy !== null} onClick={() => void sign()}>
                  <Busy busy={busy === "sign"} label="Signing off…" icon={Check}>
                    Sign off
                  </Busy>
                </button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Z-39a (D-31 (3), (7)): add someone to the cycle (or add them back), or take them out, with a reason. */
function PersonDialog({
  api,
  cycleId,
  mode,
  row,
  onClose,
  onDone,
}: {
  api: ApiClient;
  cycleId: string;
  mode: "add" | "back" | "remove";
  row?: AppraisalRow;
  onClose: () => void;
  onDone: (title: string, message: string) => void;
}) {
  const [person, setPerson] = useState(row?.employee.employeeId ?? "");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ person?: string; reason?: string }>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = row?.employee.name ?? "";

  async function submit() {
    const e = { person: person ? undefined : "Choose the person.", reason: reasonError(reason) };
    setErrors(e);
    setProblem(null);
    if (e.person || e.reason) return;
    setBusy(true);
    const r = mode === "remove" ? await removePerson(api, row!.id, reason.trim()) : await addPerson(api, cycleId, person, reason.trim());
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") return setErrors(r.fields.employeeId ? { person: "Choose someone in post." } : { reason: "Give a new reason of 1 to 500 characters." });
    if (r.kind !== "ok") return setProblem(refusal(r));
    onDone(
      mode === "remove" ? "Removed from the cycle" : mode === "back" ? "Added back" : "Added to the cycle",
      mode === "remove"
        ? `${name} is out of the cycle. Their appraisal is kept.`
        : mode === "back"
          ? `${name} is in the cycle again.`
          : `${r.data.employee.name} is in the cycle${r.data.appraiser ? `, appraised by ${r.data.appraiser.name}` : ". Name an appraiser"}.`,
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={mode === "remove" ? `Take ${name} out of the cycle?` : mode === "back" ? `Add ${name} back?` : "Add someone to the cycle"}
      description={
        mode === "remove"
          ? "Their appraisal is kept with your reason; they and their appraiser no longer see it. You can add them back while the cycle is open."
          : mode === "back"
            ? "Their appraisal carries on where it stopped."
            : "For someone the cycle left out, such as a person serving notice or below the minimum service. Their reporting manager appraises them."
      }
      submitLabel={mode === "remove" ? "Remove" : mode === "back" ? "Add back" : "Add"}
      tone={mode === "remove" ? "danger" : undefined}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      {mode === "add" && (
        <PersonPicker api={api} label="Person" findLabel="Find the person" value={person} error={errors.person} emptyLabel="Choose the person" onChange={setPerson} />
      )}
      <TextField label="Reason" value={reason} maxLength={500} disabled={busy} error={errors.reason} hint="Kept with the appraisal and in the audit log." onChange={(e) => setReason(e.target.value)} />
    </FormDialog>
  );
}

/** Z-39b (KL-166): remind those the cycle waits for, once a day per kind, and when reminders went. */
function Reminders({
  api,
  cycleId,
  counts,
  reminded,
  selfReview,
  today,
  onDone,
}: {
  api: ApiClient;
  cycleId: string;
  counts: AppraisalStageCounts;
  reminded: AppraisalCycleDetail["reminded"];
  selfReview: boolean;
  today: string;
  onDone: (message: string | null, problem: string | null) => void;
}) {
  const [busy, setBusy] = useState<"self_review" | "rating" | null>(null);
  async function remind(kind: "self_review" | "rating") {
    setBusy(kind);
    const r = await remindCycle(api, cycleId, kind);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return onDone(null, refusal(r));
    onDone(`${r.data.reminded} ${r.data.reminded === 1 ? "person is" : "people are"} reminded.`, null);
  }
  const line = (hr: string | null, auto: string | null) =>
    [auto ? `Reminded automatically on ${dayLabel(auto)}.` : null, hr === today ? "You or another HR person reminded them today." : hr ? `Last reminded by HR on ${dayLabel(hr)}.` : null]
      .filter(Boolean)
      .join(" ") || "Not reminded yet.";
  return (
    <section aria-labelledby="cycle-remind-h" className={cn(cardClass, "grid gap-3 px-5 py-4")}>
      <h2 id="cycle-remind-h" className="text-[15px] font-semibold text-ac-fg">
        Reminders
      </h2>
      <p className="text-[13px] text-ac-fg-2">In the app, and by email where your company sends email. Each can be sent once a day.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {selfReview && (
          <div className="grid gap-1.5">
            <p className="text-[12px] text-ac-muted">{line(reminded.selfReview, reminded.autoSelfReview)}</p>
            <div>
              <button type="button" className={buttonClass} disabled={busy !== null || counts.selfReview === 0 || reminded.selfReview === today} onClick={() => void remind("self_review")}>
                <Mail aria-hidden="true" className="size-4" />
                <Busy busy={busy === "self_review"} label="Reminding…">
                  {`Remind ${counts.selfReview} waiting for a self-review`}
                </Busy>
              </button>
            </div>
          </div>
        )}
        <div className="grid gap-1.5">
          <p className="text-[12px] text-ac-muted">{line(reminded.rating, reminded.autoRating)}</p>
          <div>
            <button type="button" className={buttonClass} disabled={busy !== null || reminded.rating === today} onClick={() => void remind("rating")}>
              <Mail aria-hidden="true" className="size-4" />
              <Busy busy={busy === "rating"} label="Reminding…">
                Remind appraisers
              </Busy>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

/** One cycle for HR: progress, the appraisals of the employees covered, and the cycle's actions. */
export function HrAppraisalCycle({
  api,
  cycleId,
  manage,
  today = "",
  canExport = false,
  openUrl,
}: {
  api: ApiClient;
  cycleId: string;
  manage: boolean;
  today?: string;
  /** D-78 (7): appraisals.export, held by no role by default. */
  canExport?: boolean;
  openUrl?: (url: string) => void;
}) {
  const [state, reload] = useLoad(() => getCycle(api, cycleId), [api, cycleId]);
  const lock = useAppraisalsLock(api);
  const [dialog, setDialog] = useState<"dates" | "close" | null>(null);
  const [viewing, setViewing] = useState<AppraisalRow | null>(null);
  const [people, setPeople] = useState<{ mode: "add" | "back" | "remove"; row?: AppraisalRow } | null>(null);
  const [closing, setClosing] = useState(false);
  // The header card's tabs (L1134-1137, script L2750): Overview and Departments. Calibration and
  // increments are out (IMP-074).
  const [tab, setTab] = useState<"overview" | "departments">("overview");
  const tabsId = useId();
  if (state.kind === "loading") return <LoadingRows rows={3} label="Loading the appraisal cycle" />;
  if (state.kind !== "ok")
    return (
      <>
        <PageHeader title="Appraisal cycle" />
        <ErrorState message={failMessage(state)} onRetry={reload} />
      </>
    );
  const { cycle: c, counts, appraisals, reminded } = state.data;
  const isOpen = c.status === "open";
  const unsigned = counts.total - counts.signedOff;
  const done = doneCounts(counts);
  const depts = departmentRows(appraisals);
  async function remindDepartment(d: DepartmentRow) {
    const self = d.waitingSelf.length > 0;
    const ids = self ? d.waitingSelf : d.waitingRating;
    const r = await remindCycle(api, c.id, self ? "self_review" : "rating", ids);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't send the reminder", description: refusal(r) });
    // No Undo: a reminder is a notification already sent (D-68).
    const n = r.data.reminded;
    toasts.success({
      title: "Reminder sent",
      description: `${d.department} · ${n} ${self ? (n === 1 ? "person" : "people") : n === 1 ? "appraiser" : "appraisers"}, in the app and by email.${(r.data.alreadyToday ?? 0) > 0 ? ` ${r.data.alreadyToday} had been reminded today already.` : ""}`,
    });
    reload();
  }
  const toRatings = today ? daysBetween(today, c.managerReviewDue) : null;
  const tabs: ["overview" | "departments", string, number | undefined, "chart" | "grid"][] = [
    ["overview", "Overview", undefined, "chart"],
    ["departments", "Departments", depts.length, "grid"],
  ];
  function tabKeys(e: KeyboardEvent) {
    const i = tabs.findIndex(([t]) => t === tab);
    const to = e.key === "ArrowRight" || e.key === "ArrowLeft" ? tabs[(i + 1) % 2] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[1] : undefined;
    if (!to) return;
    e.preventDefault();
    setTab(to[0]);
    document.getElementById(`${tabsId}-${to[0]}`)?.focus();
  }

  async function close() {
    setClosing(true);
    const r = await closeCycle(api, c.id, c.version);
    setClosing(false);
    if (r.kind === "signed_out") return goToSignIn();
    setDialog(null);
    if (r.kind !== "ok")
      return void toasts.error({ title: "Couldn't close the cycle", description: r.kind === "stale" ? "Someone else changed this cycle. It is shown again." : refusal(r) });
    toasts.success({ title: "Cycle closed", description: `The ${c.year} cycle is closed. Rated appraisals can still be signed off.` });
    reload();
  }

  return (
    <>
      <PageHeader
        title={`Appraisal ${c.year}`}
        description={`${dayLabel(c.periodStart)} to ${dayLabel(c.periodEnd)}${c.selfReviewDue ? ` · Self-reviews due ${dayLabel(c.selfReviewDue)}` : " · No self-review"} · Ratings due ${dayLabel(c.managerReviewDue)} · Scale: ${c.ratingLabels.map((l, i) => `${i + 1} ${l}`).join(", ")}${c.minServiceDays > 0 ? ` · Minimum service ${c.minServiceDays} days by the end of the period` : ""}`}
        actions={
          // Each action with its icon (UX-E-407). "Export ratings" is the design's primary action, for
          // a holder of appraisals.export (D-78 (7)); its "Send reminders" is the Reminders panel below.
          <>
            <Link href="/hr/appraisals" className={buttonClass}>
              <ArrowLeft aria-hidden="true" className="size-4" />
              All cycles
            </Link>
            {isOpen && (
              <button type="button" className={buttonClass} onClick={() => setPeople({ mode: "add" })}>
                <UserPlus aria-hidden="true" className="size-4" />
                Add someone
              </button>
            )}
            {manage && isOpen && (
              <>
                <button type="button" className={buttonClass} disabled={!!lock} onClick={() => setDialog("dates")}>
                  <CalendarCog aria-hidden="true" className="size-4" />
                  Change dates
                </button>
                <button type="button" className={buttonClass} disabled={!!lock} onClick={() => setDialog("close")}>
                  <Lock aria-hidden="true" className="size-4" />
                  Close cycle
                </button>
              </>
            )}
            {canExport && <ListExportButton api={api} kind="appraisalRatings" pathParams={{ cycleId: c.id }} label="Export ratings" primary openUrl={openUrl} />}
          </>
        }
        stats={<StageStrip cells={stageCells({ cycle: c, today, counts })} />}
        tabs={
          <div role="tablist" aria-label="Sections" onKeyDown={tabKeys} className={tabStripClass}>
            {tabs.map(([t, label, n, icon]) => (
              <button
                key={t}
                id={`${tabsId}-${t}`}
                type="button"
                role="tab"
                aria-selected={tab === t}
                aria-controls={`${tabsId}-pane`}
                tabIndex={tab === t ? 0 : -1}
                onClick={() => setTab(t)}
                className={tabClass(tab === t)}
              >
                <TabIcon icon={icon} />
                {label}
                {n !== undefined && <TabCount n={n} />}
              </button>
            ))}
          </div>
        }
      />
      {manage && lock && isOpen && <LockNote line={lock} />}
      <div id={`${tabsId}-pane`} role="tabpanel" aria-labelledby={`${tabsId}-${tab}`} className="flex min-w-0 flex-col gap-5">
      {tab === "departments" ? (
        <section aria-labelledby="cycle-depts-h" className={cn(cardClass, "grid min-w-0 overflow-hidden")}>
          <h2 id="cycle-depts-h" className="px-5 pt-4 pb-3 text-[15px] font-semibold text-ac-fg">
            Departments
          </h2>
          <Departments rows={depts} selfReview={c.selfReviewEnabled} open={isOpen} onRemind={manage && isOpen ? remindDepartment : undefined} />
        </section>
      ) : (
      <>
      {/* The KPI strip (L1469, hk() L2754). "Days to letters" is pay-linked and out (IMP-074); it
          gives way to the days left to the ratings' due date. */}
      <div className={cn(cardClass, "overflow-hidden [&>section]:border-t-0")}>
        <KpiStrip label="Cycle at a glance">
          <HkKpi icon={Users} tone="primary" label="Eligible" value={counts.total} sub={c.minServiceDays > 0 ? `${c.minServiceDays} days' service by ${dayLabel(c.periodEnd)}` : "Everyone in the cycle"} />
          {c.selfReviewEnabled && (
            <HkKpi
              icon={PenLine}
              tone="warning"
              label="Self-reviews"
              value={`${percent(done.selfReviews, counts.total)}%`}
              sub={`${done.selfReviews} submitted${c.selfReviewDue ? ` · due ${dayLabel(c.selfReviewDue)}` : ""}`}
              subTone="warning"
            />
          )}
          <HkKpi icon={CircleCheck} tone="info" label="Manager reviews" value={`${percent(done.ratings, counts.total)}%`} sub={`${done.ratings} done · due ${dayLabel(c.managerReviewDue)}`} />
          <HkKpi
            icon={Clock}
            tone="neutral"
            label="Days to ratings due"
            value={toRatings === null ? "—" : Math.max(0, toRatings)}
            sub={toRatings !== null && toRatings < 0 ? `Ratings were due ${dayLabel(c.managerReviewDue)}` : `Ratings due ${dayLabel(c.managerReviewDue)}`}
          />
        </KpiStrip>
      </div>
      <div className="grid items-start gap-5 min-[1001px]:grid-cols-2">
      <section aria-labelledby="cycle-progress-h" className={cn(cardClass, "grid min-w-0 overflow-hidden")}>
        <div className="grid gap-1 border-b border-ac-border px-5 py-4">
          <h2 id="cycle-progress-h" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg">
            Cycle progress
            <StatusPill status={isOpen ? "active" : "closed"} label={isOpen ? "Open" : "Closed"} />
          </h2>
          <p className="text-[12px] text-ac-muted">
            {counts.signedOff} of {counts.total} appraisals complete.
          </p>
        </div>
        <Funnel cycle={c} counts={counts} today={today} />
      </section>
      {isOpen && reminded && (
        <Reminders
          api={api}
          cycleId={c.id}
          counts={counts}
          reminded={reminded}
          selfReview={c.selfReviewEnabled}
          today={today}
          onDone={(m, p) => {
            if (p) toasts.error({ title: "Couldn't send the reminders", description: p });
            if (m) {
              toasts.success({ title: "Reminders sent", description: m });
              reload();
            }
          }}
        />
      )}
      </div>
      <section aria-labelledby="cycle-people-h" className={cn(cardClass, "grid min-w-0 gap-3 px-5 py-4")}>
        <h2 id="cycle-people-h" className="text-[15px] font-semibold text-ac-fg">
          Appraisals
        </h2>
        {appraisals.length === 0 ? (
          <p className="text-[13px] text-ac-fg-2">Nobody you cover is in this cycle.</p>
        ) : (
          <div role="region" aria-label="Appraisals table" tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
            <table className="w-full min-w-[620px] text-left text-[13px]">
              <thead className="text-[12px] text-ac-muted">
                <tr className="border-b border-ac-border">
                  <th scope="col" className="py-2 pr-3 font-medium">Employee</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Appraiser</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Stage</th>
                  <th scope="col" className="py-2 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {appraisals.map((a) => {
                  const pill = stagePill(a.stage);
                  return (
                    <tr key={a.id} className={cn("border-b border-ac-border last:border-0", a.removed && "text-ac-muted")}>
                      <td className="py-2 pr-3">
                        <span className="font-medium text-ac-fg">{a.employee.name}</span> <span className="text-ac-muted">{a.employee.employeeCode}</span>
                        {a.onProbation && (
                          <>
                            {" "}
                            <StatusPill status="pending" label="Probation" />
                          </>
                        )}
                        {a.onNotice && (
                          <>
                            {" "}
                            <StatusPill status="rejected" label="Serving notice" />
                          </>
                        )}
                        {a.employee.department && <span className="block text-[12px] text-ac-muted">{a.employee.department}</span>}
                        {a.addedReason && !a.removed && <span className="block text-[12px] text-ac-fg-2">Added by HR: {a.addedReason}</span>}
                        {a.removed && <span className="block text-[12px] text-ac-warning">Removed: {a.removed.reason}</span>}
                      </td>
                      <td className="py-2 pr-3 text-ac-fg-2">
                        {a.appraiser ? a.appraiser.name : <span className="text-ac-warning">None yet</span>}
                        {a.appraiser && a.appraiserCannotSignIn && <span className="block text-[12px] text-ac-warning">Cannot sign in</span>}
                      </td>
                      <td className="py-2 pr-3">
                        <StatusPill status={pill.status} label={pill.label} />
                      </td>
                      <td className="py-2 text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            className={buttonClass}
                            aria-label={`${a.canSignOff ? "Review and sign off" : a.canChangeAppraiser && !a.appraiser ? "Name appraiser" : "Open"} ${a.employee.name}`}
                            onClick={() => setViewing(a)}
                          >
                            {a.canSignOff ? "Review and sign off" : a.canChangeAppraiser && !a.appraiser ? "Name appraiser" : "Open"}
                          </button>
                          {a.canRemove && (
                            <button type="button" className={buttonClass} aria-label={`Remove ${a.employee.name} from the cycle`} onClick={() => setPeople({ mode: "remove", row: a })}>
                              Remove
                            </button>
                          )}
                          {a.removed && isOpen && (
                            <button type="button" className={buttonClass} aria-label={`Add ${a.employee.name} back`} onClick={() => setPeople({ mode: "back", row: a })}>
                              Add back
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </>
      )}
      </div>
      {people && (
        <PersonDialog
          api={api}
          cycleId={c.id}
          mode={people.mode}
          row={people.row}
          onClose={() => setPeople(null)}
          onDone={(t, m) => {
            setPeople(null);
            toasts.success({ title: t, description: m });
            reload();
          }}
        />
      )}
      {viewing && (
        <AppraisalDialog
          api={api}
          row={viewing}
          others={appraisals}
          onClose={() => setViewing(null)}
          onChanged={(t, m) => {
            setViewing(null);
            toasts.success({ title: t, description: m });
            reload();
          }}
        />
      )}
      {dialog === "dates" && (
        <CycleDialog
          api={api}
          existing={c}
          selfReview={c.selfReviewEnabled}
          start={{ year: String(c.year), periodStart: c.periodStart, periodEnd: c.periodEnd, selfReviewDue: c.selfReviewDue ?? "", managerReviewDue: c.managerReviewDue }}
          onOpenChange={(o) => !o && setDialog(null)}
          onSaved={() => {
            setDialog(null);
            toasts.success({ title: "Dates saved", description: "The dates are saved." });
            reload();
          }}
        />
      )}
      {dialog === "close" && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          title={`Close the ${c.year} cycle?`}
          description={
            unsigned > 0
              ? [
                  `${unsigned} ${unsigned === 1 ? "appraisal is" : "appraisals are"} not signed off.`,
                  // Z-39c (KL-168): rated ones can still be signed off after closing.
                  counts.hrReview > 0 ? `${counts.hrReview} rated: you can still sign ${counts.hrReview === 1 ? "it" : "them"} off after closing.` : null,
                  unsigned - counts.hrReview > 0 ? `${unsigned - counts.hrReview} not yet rated stay as they are and are never rated.` : null,
                ]
                  .filter(Boolean)
                  .join(" ")
              : "Every appraisal is signed off."
          }
          submitLabel="Close cycle"
          tone="danger"
          busy={closing}
          onSubmit={() => void close()}
        >
          <p className="text-[13px] text-ac-fg-2">Nothing else in a closed cycle changes, and it cannot be reopened.</p>
        </FormDialog>
      )}
    </>
  );
}
