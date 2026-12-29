"use client";
// The exits module's forms (IMP-126): HR's "Initiate separation" drawer (Profile.dc.html
// L2694-2696, the kit's right-hand drawer for HR), and the record sheet's dialogs, which the
// design does not draw (its actions changed the case in one click): confirming the terms, cancelling
// with a reason, flagging a team's item with a note and recording the exit interview. Checks run
// after a submit attempt, then the API's 422 answers land on their fields; focus goes to the first
// invalid field (components/app/first-error-focus.ts).
import { useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { Check } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFirstErrorFocus } from "@/components/app/first-error-focus";
import {
  buttonClass,
  FormDialog,
  inputClass,
  primaryClass,
} from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { goToSignIn } from "@/components/app/use-load";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Problem } from "@/features/announcements/announcement-parts";
import { PersonFind, personOption, usePeople } from "@/features/onboarding/joiner-form";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import {
  cancelExit,
  changeClearance,
  confirmExit,
  saveInterview,
  startExit,
  type Exit,
  type Rehire,
  type SeparationType,
  type Team,
} from "./exits-client";
import {
  cancelError,
  confirmErrors,
  confirmServerErrors,
  dayWords,
  exitRefusal,
  flagError,
  interviewErrors,
  startErrors,
  startServerErrors,
  TEAM_WORDS,
  TYPE_WORDS,
  TYPES,
  type ConfirmDraft,
  type ConfirmErrors,
  type InterviewDraft,
  type StartDraft,
  type StartErrors,
} from "./exits-logic";
import { Busy } from "@/components/app/busy";

export const fieldLabel = "text-[13px] font-semibold text-ac-fg";
export const fieldInput = cn(inputClass, "h-[38px] bg-ac-surface-2");
export const Req = () => (
  <span aria-hidden="true" className="text-ac-error">
    {" *"}
  </span>
);

/** A field's error line, announced, tied to its control by `aria-describedby`. */
export function FieldError({
  id,
  children,
}: {
  id: string;
  children?: string;
}) {
  return children ? (
    <p id={id} role="alert" className="text-[12px] text-ac-error">
      {children}
    </p>
  ) : null;
}

/** The kit's segmented choice (`type:"choice"`), a radio group with roving focus. */
export function Segmented<T extends string>({
  labelId,
  values,
  words,
  value,
  onChange,
  invalid,
  describedBy,
  columns = "grid-cols-2 min-[420px]:grid-cols-4",
}: {
  labelId: string;
  values: readonly T[];
  words: (v: T) => string;
  value: T | null;
  onChange: (v: T) => void;
  invalid?: boolean;
  describedBy?: string;
  columns?: string;
}) {
  return (
    <RadioGroup
      aria-labelledby={labelId}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      className={cn(
        "grid gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5",
        columns,
      )}
    >
      {values.map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "min-h-[30px] rounded-[7px] px-2 py-1 text-[12.5px] leading-tight text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
            value === v && "bg-ac-card font-semibold text-ac-fg shadow-xs",
          )}
        >
          {words(v)}
        </button>
      ))}
    </RadioGroup>
  );
}

// ---- HR's "Initiate separation" (L2694-2696) ----

/** Who may be separated: joined and not already leaving (the API's rule, 422 /employeeId). */
const separable = (status: string) =>
  status === "probation" || status === "active";

export function StartExitForm({
  api,
  today,
  person,
  onClose,
  onDone,
}: {
  api: ApiClient;
  today: string;
  /** Preset from the employee's record; otherwise HR picks the person. */
  person?: { id: string; name: string };
  onClose: () => void;
  onDone: (x: Exit) => void;
}) {
  const { including, failed, find, setFind } = usePeople(api);
  // The design presets "Resignation" (L2676): a resignation received outside the system.
  const [draft, setDraft] = useState<StartDraft>({
    employeeId: person?.id ?? "",
    type: "resignation",
    lwd: "",
    reason: "",
    note: "",
  });
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<StartErrors>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFirstErrorFocus(formRef);
  const base = useId();
  const id = (f: string) => `${base}-${f}`;
  const errors = startErrors(draft, today);
  const shown: StartErrors = { ...(tried ? errors : {}), ...server };
  const set = (d: Partial<StartDraft>) => {
    setDraft((x) => ({ ...x, ...d }));
    setServer({});
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setTried(true);
    setServer({});
    setProblem(null);
    if (Object.keys(errors).length) return focusFirstError();
    setBusy(true);
    const r = await startExit(api, {
      employeeId: draft.employeeId,
      separationType: draft.type!,
      reason: draft.reason.trim(),
      note: draft.note.trim() || null,
      finalLastWorkingDay: draft.lwd,
      waivedDays: 0,
      waiverReason: null,
    });
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const placed = startServerErrors(r.fields);
      if (Object.keys(placed).length) {
        setServer(placed);
        return focusFirstError();
      }
    }
    setProblem(
      r.kind === "forbidden"
        ? "You can't start a separation for this person: they are outside your branches, or it is you."
        : exitRefusal(r),
    );
  }

  const aria = (k: keyof StartDraft) => ({
    "aria-invalid": shown[k] ? (true as const) : undefined,
    "aria-describedby": shown[k] ? id(`${k}-e`) : undefined,
  });
  // KL-81: the search's matches, and the person chosen, who stays listed.
  const options = including([draft.employeeId]).filter((p) => separable(p.status));

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[520px]")}>
        <div className="grid gap-0.5 border-b border-ac-border px-5 pt-5 pr-12 pb-3.5">
          <DialogTitle>Initiate separation</DialogTitle>
          <DialogDescription>Recorded in the audit log</DialogDescription>
        </div>
        <form
          ref={formRef}
          noValidate
          onSubmit={submit}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 pt-[18px] pb-5">
            {person ? (
              <div className="grid gap-1">
                <span className={fieldLabel}>Employee</span>
                <span className="text-[14px] break-words text-ac-fg">
                  {person.name}
                </span>
              </div>
            ) : (
              <>
              <PersonFind id={id("find")} label="Find the employee" value={find} onChange={setFind} />
              <div className="grid gap-1.5">
                <label htmlFor={id("employeeId")} className={fieldLabel}>
                  Employee
                  <Req />
                </label>
                <select
                  id={id("employeeId")}
                  value={draft.employeeId}
                  onChange={(e) => set({ employeeId: e.target.value })}
                  {...aria("employeeId")}
                  className={fieldInput}
                >
                  <option value="">Choose a person</option>
                  {options.map((p) => (
                    <option key={p.id} value={p.id}>
                      {personOption(p)}
                    </option>
                  ))}
                </select>
                {failed && (
                  <p className="text-[12px] text-ac-muted">
                    The people list could not be loaded. Close and try again.
                  </p>
                )}
                <FieldError id={id("employeeId-e")}>
                  {shown.employeeId}
                </FieldError>
              </div>
              </>
            )}
            <div className="grid gap-1.5">
              <span id={id("type-l")} className={fieldLabel}>
                Separation type
                <Req />
              </span>
              <Segmented
                labelId={id("type-l")}
                values={TYPES}
                words={(t) => TYPE_WORDS[t]}
                value={draft.type}
                onChange={(type) => set({ type })}
                invalid={!!shown.type}
                describedBy={shown.type ? id("type-e") : undefined}
              />
              <FieldError id={id("type-e")}>{shown.type}</FieldError>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={id("lwd")} className={fieldLabel}>
                Last working day
                <Req />
              </label>
              <input
                id={id("lwd")}
                type="date"
                value={draft.lwd}
                onChange={(e) => set({ lwd: e.target.value })}
                aria-invalid={shown.lwd ? true : undefined}
                aria-describedby={[id("lwd-h"), shown.lwd ? id("lwd-e") : ""]
                  .filter(Boolean)
                  .join(" ")}
                className={fieldInput}
              />
              <p id={id("lwd-h")} className="text-[12px] text-ac-muted">
                Final: they go on notice until then, and sign-in ends after it.
              </p>
              <FieldError id={id("lwd-e")}>{shown.lwd}</FieldError>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={id("reason")} className={fieldLabel}>
                Reason
                <Req />
              </label>
              <input
                id={id("reason")}
                autoComplete="off"
                maxLength={200}
                value={draft.reason}
                onChange={(e) => set({ reason: e.target.value })}
                {...aria("reason")}
                className={fieldInput}
              />
              <FieldError id={id("reason-e")}>{shown.reason}</FieldError>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={id("note")} className={fieldLabel}>
                Notes
              </label>
              <textarea
                id={id("note")}
                rows={3}
                maxLength={2000}
                value={draft.note}
                onChange={(e) => set({ note: e.target.value })}
                {...aria("note")}
                className={cn(
                  fieldInput,
                  "h-auto min-h-[84px] resize-y py-2 leading-normal",
                )}
              />
              <FieldError id={id("note-e")}>{shown.note}</FieldError>
            </div>
          </div>
          {/* The refusal sits by the buttons just pressed, not above the fields (UX-F-047). */}
          {problem && (
            <div className="px-5 pb-3">
              <Problem>{problem}</Problem>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ac-border bg-ac-card/90 py-3 pr-4 pl-5">
            <button
              type="button"
              className={cn(buttonClass, "h-8")}
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={cn(primaryClass, "h-8 px-3.5")}
              disabled={busy}
            >
              <Busy busy={busy} label="Starting separation…" icon={Check} iconStroke={2.25}>
                Start separation
              </Busy>
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- The sheet's dialogs ----

/** A dialog whose fields are checked after a submit attempt and whose first invalid field takes focus.
 * `wrap` is the dialog's own ref to the element around its fields. */
function useSubmit<T>(
  wrap: RefObject<HTMLDivElement | null>,
  send: () => Promise<Result<T>>,
  onDone: (x: T) => void,
  invalid: () => boolean,
  place?: (fields: Record<string, string>) => boolean,
) {
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const focusFirstError = useFirstErrorFocus(wrap);
  async function submit() {
    setTried(true);
    setProblem(null);
    if (invalid()) return focusFirstError();
    setBusy(true);
    const r = await send();
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid" && place?.(r.fields)) return focusFirstError();
    setProblem(exitRefusal(r));
  }
  return { tried, busy, problem, submit };
}

function Field({
  id,
  label,
  required,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={fieldLabel}>
        {label}
        {required && <Req />}
      </label>
      {children}
      {hint && (
        <p id={`${id}-h`} className="text-[12px] text-ac-muted">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-e`}>{error}</FieldError>
    </div>
  );
}

const described = (id: string, hint: boolean, error?: string) => ({
  "aria-invalid": error ? (true as const) : undefined,
  "aria-describedby":
    [hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") ||
    undefined,
});

export function ConfirmDialog({
  api,
  exit,
  today,
  onClose,
  onDone,
}: {
  api: ApiClient;
  exit: Exit;
  today: string;
  onClose: () => void;
  onDone: (x: Exit) => void;
}) {
  const [d, setD] = useState<ConfirmDraft>({
    type: exit.separationType,
    lwd:
      exit.finalLastWorkingDay ??
      exit.managerLastWorkingDay ??
      exit.requestedLastWorkingDay,
    waived: String(exit.waivedDays ?? 0),
    waiverReason: exit.waiverReason ?? "",
  });
  const [server, setServer] = useState<ConfirmErrors>({});
  const errors = confirmErrors(d, today);
  const wrap = useRef<HTMLDivElement>(null);
  const s = useSubmit(
    wrap,
    () =>
      confirmExit(api, exit.id, exit.version, {
        separationType: d.type,
        finalLastWorkingDay: d.lwd,
        waivedDays: Number(d.waived.trim()),
        waiverReason: d.waiverReason.trim() || null,
      }),
    onDone,
    () => Object.keys(errors).length > 0,
    (fields) => {
      const placed = confirmServerErrors(fields);
      setServer(placed);
      return Object.keys(placed).length > 0;
    },
  );
  const shown: ConfirmErrors = { ...(s.tried ? errors : {}), ...server };
  const base = useId();
  const id = (f: string) => `${base}-${f}`;
  const set = (x: Partial<ConfirmDraft>) => {
    setD((v) => ({ ...v, ...x }));
    setServer({});
  };
  const first = exit.status === "submitted" || exit.status === "accepted";
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={first ? "Confirm the exit's terms" : "Change the exit's terms"}
      description={`${exit.employee.displayName} goes on notice until the final last working day; sign-in ends after it, and the four clearance items open.`}
      submitLabel={first ? "Confirm" : "Save terms"}
      busy={s.busy}
      problem={s.problem}
      onSubmit={() => void s.submit()}
    >
      <div ref={wrap} className="grid gap-4">
        <p className="rounded-lg bg-ac-surface-2 px-3 py-2 text-[13px] text-ac-fg-2">{`Notice owed: ${exit.noticeDays} days, to ${dayWords(exit.policyLastWorkingDay)} by notice.`}</p>
        <Field id={id("type")} label="Separation type" required>
          <select
            id={id("type")}
            value={d.type}
            onChange={(e) => set({ type: e.target.value as SeparationType })}
            className={fieldInput}
          >
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_WORDS[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id={id("lwd")}
          label="Final last working day"
          required
          error={shown.lwd}
        >
          <input
            id={id("lwd")}
            type="date"
            value={d.lwd}
            onChange={(e) => set({ lwd: e.target.value })}
            {...described(id("lwd"), false, shown.lwd)}
            className={fieldInput}
          />
        </Field>
        <Field
          id={id("waived")}
          label="Days waived"
          hint="Of a notice shortfall, if any. The API refuses more than the shortfall."
          error={shown.waived}
        >
          <input
            id={id("waived")}
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={d.waived}
            onChange={(e) => set({ waived: e.target.value })}
            {...described(id("waived"), true, shown.waived)}
            className={cn(fieldInput, "tabular-nums")}
          />
        </Field>
        <Field
          id={id("waiverReason")}
          label="Waiver reason"
          required={Number(d.waived) > 0}
          error={shown.waiverReason}
        >
          <input
            id={id("waiverReason")}
            autoComplete="off"
            maxLength={500}
            value={d.waiverReason}
            onChange={(e) => set({ waiverReason: e.target.value })}
            {...described(id("waiverReason"), false, shown.waiverReason)}
            className={fieldInput}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

export function CancelDialog({
  api,
  exit,
  onClose,
  onDone,
}: {
  api: ApiClient;
  exit: Exit;
  onClose: () => void;
  onDone: (x: Exit) => void;
}) {
  const [reason, setReason] = useState("");
  const error = cancelError(reason);
  const wrap = useRef<HTMLDivElement>(null);
  const s = useSubmit(
    wrap,
    () => cancelExit(api, exit.id, exit.version, reason.trim()),
    onDone,
    () => !!error,
  );
  const fieldId = useId();
  const shown = s.tried ? error : undefined;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Cancel ${exit.employee.displayName}'s exit`}
      description="They return to the status they had before notice, without an exit date. The clearance stays as history."
      submitLabel="Cancel exit"
      tone="danger"
      busy={s.busy}
      problem={s.problem}
      onSubmit={() => void s.submit()}
    >
      <div ref={wrap}>
        <Field
          id={fieldId}
          label="Reason"
          required
          hint="An appeal upheld, or the resignation retracted with HR's agreement."
          error={shown}
        >
          <textarea
            id={fieldId}
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            {...described(fieldId, true, shown)}
            className={cn(
              fieldInput,
              "h-auto min-h-[84px] resize-y py-2 leading-normal",
            )}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

export function FlagDialog({
  api,
  exit,
  team,
  onClose,
  onDone,
}: {
  api: ApiClient;
  exit: Exit;
  team: Team;
  onClose: () => void;
  onDone: (x: Exit) => void;
}) {
  const current = exit.clearance.find((c) => c.team === team);
  const [note, setNote] = useState(
    current?.state === "flagged" ? (current.note ?? "") : "",
  );
  const error = flagError(note);
  const wrap = useRef<HTMLDivElement>(null);
  const s = useSubmit(
    wrap,
    () => changeClearance(api, exit.id, team, "flagged", note.trim()),
    onDone,
    () => !!error,
  );
  const fieldId = useId();
  const shown = s.tried ? error : undefined;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Flag ${TEAM_WORDS[team]} clearance`}
      description="A flag never holds the settlement: what is open becomes a recovery line or a note on it."
      submitLabel="Flag"
      busy={s.busy}
      problem={s.problem}
      onSubmit={() => void s.submit()}
    >
      <div ref={wrap}>
        <Field id={fieldId} label="What is still open" required error={shown}>
          <textarea
            id={fieldId}
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            {...described(fieldId, false, shown)}
            className={cn(
              fieldInput,
              "h-auto min-h-[84px] resize-y py-2 leading-normal",
            )}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

const REHIRE: [Rehire | "none", string][] = [
  ["yes", "Yes"],
  ["no", "No"],
  ["review", "Review"],
  ["none", "Not decided"],
];

export function InterviewDialog({
  api,
  exit,
  today,
  onClose,
  onDone,
}: {
  api: ApiClient;
  exit: Exit;
  today: string;
  onClose: () => void;
  onDone: (x: Exit) => void;
}) {
  const iv = exit.interview;
  const [d, setD] = useState<InterviewDraft>({
    on: iv?.interviewOn ?? "",
    notes: iv?.notes ?? "",
    rehire: iv?.rehire ?? null,
  });
  const errors = interviewErrors(d, exit.submittedOn, today);
  const wrap = useRef<HTMLDivElement>(null);
  const s = useSubmit(
    wrap,
    () =>
      saveInterview(api, exit.id, {
        interviewOn: d.on || null,
        notes: d.notes.trim() || null,
        rehire: d.rehire,
      }),
    onDone,
    () => Object.keys(errors).length > 0,
    (fields) => Object.keys(fields).length > 0,
  );
  const shown = s.tried ? errors : {};
  const base = useId();
  const id = (f: string) => `${base}-${f}`;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Exit interview"
      description="Only exit managers read it, never the leaver; each read is recorded."
      submitLabel="Save interview"
      busy={s.busy}
      problem={s.problem}
      onSubmit={() => void s.submit()}
    >
      <div ref={wrap} className="grid gap-4">
        <Field id={id("on")} label="Interview date" error={shown.on}>
          <input
            id={id("on")}
            type="date"
            value={d.on}
            onChange={(e) => setD((x) => ({ ...x, on: e.target.value }))}
            {...described(id("on"), false, shown.on)}
            className={fieldInput}
          />
        </Field>
        <Field id={id("notes")} label="HR notes" error={shown.notes}>
          <textarea
            id={id("notes")}
            rows={4}
            maxLength={4000}
            value={d.notes}
            onChange={(e) => setD((x) => ({ ...x, notes: e.target.value }))}
            {...described(id("notes"), false, shown.notes)}
            className={cn(
              fieldInput,
              "h-auto min-h-[96px] resize-y py-2 leading-normal",
            )}
          />
        </Field>
        <div className="grid gap-1.5">
          <span id={id("rehire-l")} className={fieldLabel}>
            Fit to rehire
          </span>
          <Segmented
            labelId={id("rehire-l")}
            values={REHIRE.map(([v]) => v)}
            words={(v) => REHIRE.find(([x]) => x === v)![1]}
            value={d.rehire ?? "none"}
            onChange={(v) =>
              setD((x) => ({ ...x, rehire: v === "none" ? null : v }))
            }
          />
        </div>
      </div>
    </FormDialog>
  );
}
