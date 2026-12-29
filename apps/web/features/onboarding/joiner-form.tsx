"use client";
// "Add a new joiner" (Onboarding.dc.html L1193-1257, L2136-2140; the kit's right-hand drawer for
// more than six fields, L2009-2016). Pickers replace the design's free text and sample lists
// (IMPLEMENTATION_DECISIONS "IMP-121 and IMP-122", point 1): the company's designations,
// departments (a position needs one; a project addition), active branches as the design's
// segmented choice, and people who have joined and not left as the reporting manager and an
// optional buddy. The design's grade, salary template and CTC range hint have no source, so they
// are left out (recorded). The name is asked as first and last name, as the record keeps them.
// The welcome to the personal address is only recorded (KL-108; IMP-135 notifies a joiner who can
// already sign in), and the switch says so (IMP-136).
import { useId, useRef, useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFirstErrorFocus } from "@/components/app/first-error-focus";
import { Busy, buttonClass, inputClass, primaryClass } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Problem } from "@/features/announcements/announcement-parts";
import { type EmployeeSummary } from "@/features/employees/employees-client";
import { FIND_HINT, usePersonSearch } from "@/features/employees/person-picker";
import { listBranches, listDepartments, listDesignations, type Branch, type Department, type Designation } from "@/features/organization/org-client";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import { addJoiner, type Onboarding } from "./onboarding-client";
import { emptyJoiner, joinerErrors, joinerServerErrors, toJoinerInput, type JoinerDraft, type JoinerErrors, type JoinerField } from "./onboarding-logic";

type Choices = { branches: Branch[]; departments: Department[]; designations: Designation[] };

/** People who may manage or buddy a joiner: joined and not left (the API's rule, writes.go). */
export const canHelp = (p: EmployeeSummary) => p.status === "probation" || p.status === "active" || p.status === "on_notice";
export const personOption = (p: EmployeeSummary) => `${p.displayName} · ${p.employeeCode}`;

/** People to choose from (KL-81): the directory searched on the server through a PersonFind field,
 * those who have joined and not left. `including` keeps each chosen person listed after the search
 * moves on. */
export function usePeople(api: ApiClient) {
  const s = usePersonSearch(api);
  const people = s.matches.filter(canHelp);
  const including = (ids: (string | null | undefined)[]) => {
    const out = [...people];
    for (const id of ids) {
      const p = id ? s.seen(id) : undefined;
      if (p && !out.some((x) => x.id === p.id)) out.push(p);
    }
    return out;
  };
  return { people, including, failed: s.failed, hint: s.hint, find: s.find, setFind: s.setFind };
}

/** The search field for usePeople, in the design's field style. */
export function PersonFind({ id, label, value, onChange, className }: { id: string; label: string; value: string; onChange: (v: string) => void; className?: string }) {
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <label htmlFor={id} className={fieldLabel}>
        {label}
      </label>
      <input id={id} type="search" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-h`} className={fieldInput} />
      <p id={`${id}-h`} className="text-[12px] text-ac-muted">
        {FIND_HINT}
      </p>
    </div>
  );
}

export const fieldLabel = "text-[13px] font-semibold text-ac-fg";
export const fieldInput = cn(inputClass, "h-[38px] bg-ac-surface-2");
export const Req = () => (
  <span aria-hidden="true" className="text-ac-error">
    {" *"}
  </span>
);

export function JoinerForm({ api, onClose, onDone }: { api: ApiClient; onClose: () => void; onDone: (saved: Onboarding, draft: JoinerDraft) => void }) {
  const [choices] = useLoad(async (): Promise<Result<Choices>> => {
    const [b, d, g] = await Promise.all([listBranches(api), listDepartments(api), listDesignations(api)]);
    for (const r of [b, d, g]) if (r.kind !== "ok") return r;
    const active = <T extends { status: string }>(r: Result<T[]>) => (r.kind === "ok" ? r.data.filter((x) => x.status === "active") : []);
    return { kind: "ok", data: { branches: active(b), departments: active(d), designations: active(g) } };
  }, [api]);
  const { including, hint: peopleHint, find, setFind } = usePeople(api);
  const [raw, setDraft] = useState<JoinerDraft>(() => emptyJoiner(""));
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<JoinerErrors>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFirstErrorFocus(formRef);
  const base = useId();
  const id = (f: string) => `${base}-${f}`;

  const branches = choices.kind === "ok" ? choices.data.branches : [];
  const departments = choices.kind === "ok" ? choices.data.departments : [];
  const designations = choices.kind === "ok" ? choices.data.designations : [];
  // The branch is preset to the first active one, as the design presets its first (L2106).
  const draft = { ...raw, branchId: raw.branchId || branches[0]?.id || "" };
  const errors = joinerErrors(draft);
  const shown: JoinerErrors = { ...(tried ? errors : {}), ...server };
  const set = (d: Partial<JoinerDraft>) => {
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
    const r = await addJoiner(api, toJoinerInput(draft));
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data, draft);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const placed = joinerServerErrors(r.fields);
      if (Object.keys(placed).length) {
        setServer(placed);
        return focusFirstError();
      }
    }
    setProblem(r.kind === "forbidden" ? "You don't have permission to add joiners." : failMessage(r));
  }

  const err = (k: JoinerField) =>
    shown[k] ? (
      <p id={id(`${k}-e`)} role="alert" className="text-[12px] text-ac-error">
        {shown[k]}
      </p>
    ) : null;
  const aria = (k: JoinerField, hint?: string) => ({
    "aria-invalid": shown[k] ? (true as const) : undefined,
    "aria-describedby": [hint, shown[k] ? id(`${k}-e`) : ""].filter(Boolean).join(" ") || undefined,
  });
  const text = (k: JoinerField, label: string, props: { type?: string; inputMode?: "decimal" | "email"; autoComplete?: string; hint?: string } = {}) => (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id(k)} className={fieldLabel}>
        {label}
        <Req />
      </label>
      <input
        id={id(k)}
        type={props.type ?? "text"}
        inputMode={props.inputMode}
        autoComplete={props.autoComplete ?? "off"}
        value={draft[k]}
        onChange={(e) => set({ [k]: e.target.value })}
        {...aria(k, props.hint ? id(`${k}-h`) : undefined)}
        className={fieldInput}
      />
      {props.hint && (
        <p id={id(`${k}-h`)} className="text-[12px] text-ac-muted">
          {props.hint}
        </p>
      )}
      {err(k)}
    </div>
  );
  const select = (k: JoinerField, label: string, empty: string, options: { value: string; label: string }[], required = true, hint?: string) => (
    <div className="grid content-start gap-1.5 sm:col-span-2">
      <label htmlFor={id(k)} className={fieldLabel}>
        {label}
        {required && <Req />}
      </label>
      <select id={id(k)} value={draft[k]} onChange={(e) => set({ [k]: e.target.value })} {...aria(k, hint ? id(`${k}-h`) : undefined)} className={fieldInput}>
        <option value="">{empty}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && (
        <p id={id(`${k}-h`)} className="text-[12px] text-ac-muted">
          {hint}
        </p>
      )}
      {err(k)}
    </div>
  );
  const chip = (on: boolean) =>
    cn(
      "h-8 rounded-lg border px-2.5 text-[12.5px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
      on ? "border-ac-primary bg-ac-primary-soft font-semibold text-ac-primary-soft-fg" : "border-ac-border-strong bg-ac-card text-ac-fg-2 hover:text-ac-fg",
    );
  const peopleOptions = including([draft.reportingManagerId, draft.buddyEmployeeId]).map((p) => ({ value: p.id, label: personOption(p) }));

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[520px]")}>
        <div className="grid gap-0.5 border-b border-ac-border px-5 pt-5 pr-12 pb-3.5">
          <DialogTitle>Add a new joiner</DialogTitle>
          <DialogDescription>Creates their employee record and their onboarding checklist</DialogDescription>
        </div>
        <form ref={formRef} noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 content-start gap-x-3 gap-y-4 overflow-y-auto px-5 pt-[18px] pb-5 sm:grid-cols-2">
            {choices.kind !== "loading" && choices.kind !== "ok" && (
              <p className="text-[12px] text-ac-muted sm:col-span-2">The designations, departments and branches could not be read. Close the form and try again.</p>
            )}
            {text("firstName", "First name", { autoComplete: "off" })}
            {text("lastName", "Last name")}
            <div className="sm:col-span-2">{text("personalEmail", "Personal email", { type: "email", inputMode: "email" })}</div>
            {select(
              "designationId",
              "Designation",
              "Choose a designation",
              designations.map((d) => ({ value: d.id, label: d.name })),
            )}
            {select(
              "departmentId",
              "Department",
              "Choose a department",
              departments.map((d) => ({ value: d.id, label: d.name })),
            )}
            {text("ctc", "Annual CTC offered", { inputMode: "decimal", hint: "In rupees a year. Only HR and salary readers see it." })}
            {text("joiningDate", "Joining date", { type: "date" })}
            <div className="grid gap-1.5 sm:col-span-2">
              <span id={id("branch-l")} className={fieldLabel}>
                Branch
                <Req />
              </span>
              <RadioGroup aria-labelledby={id("branch-l")} {...aria("branchId")} className="flex flex-wrap gap-1.5">
                {branches.map((b) => (
                  <button key={b.id} type="button" role="radio" aria-checked={draft.branchId === b.id} onClick={() => set({ branchId: b.id })} className={chip(draft.branchId === b.id)}>
                    {b.name}
                  </button>
                ))}
              </RadioGroup>
              {err("branchId")}
            </div>
            <PersonFind id={id("find")} label="Find a manager or buddy" value={find} onChange={setFind} className="sm:col-span-2" />
            {select("reportingManagerId", "Reporting manager", "Choose a manager", peopleOptions, true, peopleHint)}
            {select("buddyEmployeeId", "Buddy", "No buddy yet", peopleOptions, false, "Optional. You can assign one later.")}
            <div className="grid gap-1.5 sm:col-span-2">
              <label htmlFor={id("welcome")} className="flex cursor-pointer items-center gap-3 rounded-lg border border-ac-border bg-ac-surface-2 px-3 py-2.5">
                <span className="flex-1 text-[13px] text-ac-fg">Request the welcome email</span>
                <Switch id={id("welcome")} checked={draft.sendWelcomeEmail} onCheckedChange={(v) => set({ sendWelcomeEmail: v })} aria-describedby={id("welcome-h")} />
              </label>
              <p id={id("welcome-h")} className="text-[12px] text-ac-muted">
                Recorded for now: the email to their personal address isn&apos;t sent yet. A joiner who can already sign in gets a notification.
              </p>
            </div>
          </div>
          {/* The refusal sits by the buttons just pressed, not above the fields (UX-F-047). */}
          {problem && (
            <div className="px-5 pb-3">
              <Problem>{problem}</Problem>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ac-border bg-ac-card/90 py-3 pr-4 pl-5">
            <button type="button" className={cn(buttonClass, "h-8")} disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className={cn(primaryClass, "h-8 px-3.5")} disabled={busy}>
              <Busy busy={busy} label="Adding…" icon={Check} iconStroke={2.25}>
                {draft.sendWelcomeEmail ? "Add and request welcome email" : "Add joiner"}
              </Busy>
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
