"use client";
// IMP-134: the directory's drawers (Clients.dc.html "drawerVals"): the three-step project form,
// the client form with its primary contact, assigning people, changing an assignment and, for
// people who may not change assignments, a request to the help desk. Each form checks what the
// design checks, focuses the first field in error and shows the API's refusals on their fields.
// Billing: a new project is not billable unless chosen (owner decision 2026-12-05, over the
// design's "Billable" default; IMP-074); an assignment's billing is taken from its project and
// stays editable (IMP-133 spec, point 9), and the API still requires it (BR-PRJ-001).
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { CircleAlert } from "lucide-react";
import { Busy, SelectField, TextField, buttonClass, inputClass, primaryClass, tabClass, tabStripClass } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import { raiseTicket } from "@/features/helpdesk/helpdesk-client";
import { PersonPicker } from "@/features/employees/person-picker";
import { codeFromName, percent, validateAssign, validateClient, validateProject } from "./directory-logic";
import {
  createAssignmentKeyed,
  createClientKeyed,
  createProjectKeyed,
  formatDate,
  listAllClients,
  updateAssignment,
  updateClient,
  updateProject,
  type Assignment,
  type Client,
  type Project,
  type ProjectStatus,
} from "./projects-client";
import { assignmentConflict, assignmentFieldText } from "./assignment-rules";

export type Choice = { value: string; label: string };
type Errors = Record<string, string>;

// ---- Parts ----

/** A drawer with a header, a scrolling body and a footer with the form's buttons. */
export function Drawer({
  title,
  description,
  busy,
  submitLabel,
  busyLabel,
  problem,
  onClose,
  onSubmit,
  formRef,
  above,
  children,
}: {
  title: string;
  description: string;
  busy: boolean;
  submitLabel: string;
  busyLabel: string;
  problem: string | null;
  onClose: () => void;
  onSubmit: () => void;
  formRef: RefObject<HTMLFormElement | null>;
  above?: ReactNode;
  children: ReactNode;
}) {
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!busy) onSubmit();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[520px]")}>
        <div className="grid gap-1 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </div>
        {above}
        <form ref={formRef} noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          {/* Focusable, so a keyboard can scroll it on a short screen (axe scrollable-region-focusable). */}
          <div
            role="region"
            aria-label={`${title} form`}
            tabIndex={0}
            className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
          >
            {children}
          </div>
          {/* The refusal sits by the buttons just pressed, not above the fields (UX-F-047). */}
          {problem && (
            <p role="alert" className="mx-5 my-3 flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
              {problem}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 border-t border-ac-border px-5 py-3">
            <button type="button" className={buttonClass} onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className={primaryClass} aria-busy={busy || undefined}>
              <Busy busy={busy} label={busyLabel}>
                {submitLabel}
              </Busy>
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Heading({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <h3 className="flex items-baseline gap-2 border-b border-ac-border pb-1 text-[12px] font-semibold tracking-wide text-ac-muted uppercase">
      {children}
      {hint && <span className="font-normal tracking-normal normal-case">{hint}</span>}
    </h3>
  );
}

/** A choice of a few options as radios (the design's "choice" field). */
export function ChoiceField({
  name,
  label,
  options,
  value,
  onChange,
  error,
  hint,
}: {
  name: string;
  label: string;
  options: Choice[];
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
}) {
  const id = `choice-${name}`;
  return (
    <div className="grid gap-1.5" data-field={name}>
      <span id={`${id}-l`} className="text-[13px] text-ac-fg">
        {label}
      </span>
      <RadioGroup
        role="radiogroup"
        aria-labelledby={`${id}-l`}
        aria-describedby={[hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") || undefined}
        aria-invalid={error ? true : undefined}
        className="flex flex-wrap gap-1 rounded-lg border border-ac-border bg-ac-surface-2 p-1"
      >
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              "h-8 rounded-md px-3 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
              value === o.value ? "bg-ac-card font-semibold text-ac-fg shadow-sm" : "text-ac-fg-2 hover:text-ac-fg",
            )}
          >
            {o.label}
          </button>
        ))}
      </RadioGroup>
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

function AreaField({ name, label, value, onChange, error, placeholder }: { name: string; label: string; value: string; onChange: (v: string) => void; error?: string; placeholder?: string }) {
  const id = `area-${name}`;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-[13px] text-ac-fg">
        {label}
      </Label>
      <textarea
        id={id}
        name={name}
        rows={3}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-e` : undefined}
        className={cn(inputClass, "h-auto py-2")}
      />
      {error && (
        <p id={`${id}-e`} className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** Focuses the first field in error, in the order given. */
function focusFirst(form: HTMLFormElement | null, order: string[], errors: Errors) {
  const key = order.find((k) => errors[k]);
  if (!form || !key) return;
  const el = form.querySelector<HTMLElement>(`[name="${key}"]`) ?? form.querySelector<HTMLElement>(`[data-field="${key}"] [role="radio"]`);
  el?.focus();
}

/** What a refusal means for the form: field messages, or one sentence. */
function refusal(f: Fail, fieldText: (pointer: string, code: string) => string | undefined, conflict: (code?: string) => string | undefined): { fields: Errors; problem: string | null } {
  if (f.kind === "signed_out") goToSignIn();
  if (f.kind === "invalid") {
    const fields: Errors = {};
    for (const [pointer, code] of Object.entries(f.fields)) {
      const text = fieldText(pointer, code);
      if (text) fields[pointer] = text;
    }
    return { fields, problem: Object.keys(fields).length ? null : failMessage(f) };
  }
  if (f.kind === "conflict") return { fields: {}, problem: conflict(f.code) ?? failMessage(f) };
  return { fields: {}, problem: failMessage(f) };
}

const blank = (s: string) => s.trim() || undefined;
const orNull = (s: string) => s.trim() || null;

// ---- Project ----

const STEPS = [
  { id: "det", label: "Details" },
  { id: "plan", label: "Schedule & budget" },
  { id: "ppl", label: "People" },
] as const;
type Step = (typeof STEPS)[number]["id"];
const STEP_OF: Record<string, Step> = {
  name: "det",
  clientId: "det",
  code: "det",
  externalKey: "det",
  description: "det",
  billable: "det",
  startDate: "plan",
  endDate: "plan",
  status: "plan",
  estimatedHours: "plan",
  warnAt: "plan",
  managerEmployeeId: "ppl",
};
const PROJECT_ORDER = ["name", "clientId", "code", "externalKey", "description", "billable", "startDate", "endDate", "status", "estimatedHours", "warnAt", "managerEmployeeId"];
const POINTER: Record<string, string> = { warnAtPercent: "warnAt" };

const PROJECT_TEXT: Record<string, string> = {
  name: "Enter a project name of up to 200 characters.",
  code: "Use up to 20 capital letters, digits, - or _, starting with a letter or digit.",
  externalKey: "Use 2–10 capital letters, digits or underscores, starting with a letter.",
  estimatedHours: "Enter hours as a number, up to 2 decimal places.",
  warnAt: "Use 1–100%.",
  endDate: "End date is before the start date.",
  startDate: "Enter a start date.",
  clientId: "Choose an active client.",
  managerEmployeeId: "Choose a manager in this company.",
  description: "Keep the description under 4,000 characters.",
};

export function ProjectForm({
  api,
  project,
  people,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  /** The project being edited; a new one when absent. */
  project?: Project;
  people: Choice[] | null;
  onClose: () => void;
  onSaved: (p: Project, created: boolean) => void;
}) {
  const editing = !!project;
  const [step, setStep] = useState<Step>("det");
  const [clients, setClients] = useState<Choice[] | null>(null);
  const [codeTouched, setCodeTouched] = useState(editing);
  const [f, setF] = useState({
    name: project?.name ?? "",
    clientId: project?.client.id ?? "",
    code: project?.code ?? "",
    externalKey: project?.externalKey ?? "",
    description: project?.description ?? "",
    billable: project ? String(project.billable) : "false",
    startDate: project?.startDate ?? "",
    endDate: project?.endDate ?? "",
    status: project?.status ?? "active",
    estimatedHours: project?.estimatedHours ? String(Number(project.estimatedHours)) : "",
    warnAt: String(project?.warnAtPercent ?? 80),
    managerEmployeeId: project?.manager?.id ?? "",
  });
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A new request each time errors are shown; the focus moves once they are on screen.
  const [focusOn, setFocusOn] = useState<{ errors: Errors } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (editing) return;
    let live = true;
    void listAllClients(api).then((r) => live && setClients(r.kind === "ok" ? r.data.filter((c) => c.status === "active").map((c) => ({ value: c.id, label: c.name })) : []));
    return () => {
      live = false;
    };
  }, [api, editing]);
  useEffect(() => {
    if (focusOn) focusFirst(formRef.current, PROJECT_ORDER, focusOn.errors);
  }, [focusOn]);

  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  function setName(v: string) {
    setF((x) => ({ ...x, name: v, code: codeTouched ? x.code : v.trim() ? codeFromName(v) : "" }));
  }
  function show(e: Errors) {
    setErrors(e);
    const first = PROJECT_ORDER.find((k) => e[k]);
    if (first) {
      setStep(STEP_OF[first]!);
      setFocusOn({ errors: e });
    }
  }

  async function save() {
    setProblem(null);
    const e = validateProject({ ...f }, editing);
    if (Object.keys(e).length) return show(e);
    setErrors({});
    setBusy(true);
    const warnAtPercent = Number(f.warnAt || 80);
    const r = editing
      ? await updateProject(api, project!.id, project!.version, {
          name: f.name.trim(),
          description: orNull(f.description),
          managerEmployeeId: f.managerEmployeeId || null,
          billable: f.billable === "true",
          endDate: f.endDate || null,
          estimatedHours: orNull(f.estimatedHours),
          status: f.status as ProjectStatus,
          warnAtPercent,
          externalKey: orNull(f.externalKey),
        })
      : await createProjectKeyed(api, {
          clientId: f.clientId,
          code: f.code.trim(),
          name: f.name.trim(),
          startDate: f.startDate,
          billable: f.billable === "true",
          ...(blank(f.description) ? { description: f.description.trim() } : {}),
          ...(f.managerEmployeeId ? { managerEmployeeId: f.managerEmployeeId } : {}),
          ...(f.endDate ? { endDate: f.endDate } : {}),
          ...(blank(f.estimatedHours) ? { estimatedHours: f.estimatedHours.trim() } : {}),
          warnAtPercent,
          ...(blank(f.externalKey) ? { externalKey: f.externalKey.trim() } : {}),
        });
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data, !editing);
    const out = refusal(
      r,
      (pointer) => {
        const k = POINTER[pointer] ?? pointer;
        return PROJECT_TEXT[k] ? k : undefined;
      },
      (code) =>
        code === "duplicate_code" ? "Another project already uses this code." : code === "duplicate_external_key" ? "Another project already uses this key." : undefined,
    );
    const fields: Errors = {};
    for (const k of Object.values(out.fields)) fields[k] = PROJECT_TEXT[k]!;
    if (Object.keys(fields).length) show(fields);
    setProblem(out.problem);
  }

  const stepErrors = (s: Step) => Object.keys(errors).some((k) => STEP_OF[k] === s);
  const err = (k: string) => errors[k];
  const statusChoices: Choice[] = [
    { value: "active", label: "Active" },
    { value: "on_hold", label: "On hold" },
    { value: "closed", label: "Closed" },
  ];
  return (
    <Drawer
      title={editing ? `Edit ${project!.name}` : "New project"}
      description={editing ? "Changes apply to timesheets from today." : "Projects organise timesheets: who can log time where, for how long."}
      busy={busy}
      submitLabel={editing ? "Save changes" : "Create project"}
      busyLabel={editing ? "Saving…" : "Creating…"}
      problem={problem}
      onClose={onClose}
      onSubmit={() => void save()}
      formRef={formRef}
      above={
        <div role="tablist" aria-label="Steps" className={cn(tabStripClass, "mx-0 px-4")}>
          {STEPS.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              id={`step-${s.id}`}
              aria-selected={step === s.id}
              aria-controls={`panel-${s.id}`}
              onClick={() => setStep(s.id)}
              // The kit's tab classes (UX-F-023), with the step number as the tab's lead.
              className={tabClass(step === s.id)}
            >
              <span aria-hidden="true" className="grid size-5 place-items-center rounded-full bg-ac-hover text-[11px] tabular-nums">
                {i + 1}
              </span>
              {s.label}
              {stepErrors(s.id) && (
                <>
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-ac-error" />
                  <span className="sr-only">, has errors</span>
                </>
              )}
            </button>
          ))}
        </div>
      }
    >
      <div role="tabpanel" id="panel-det" aria-labelledby="step-det" hidden={step !== "det"} className="grid gap-4">
        <Heading>Basics</Heading>
        <TextField name="name" label="Project name" placeholder="e.g. POS Modernisation" value={f.name} onChange={(e) => setName(e.target.value)} error={err("name")} />
        {editing ? (
          <p className="text-[13px] text-ac-fg-2">
            {project!.client.name} · <span className="font-mono">{project!.code}</span>
            <span className="block text-[12px] text-ac-muted">The client and the code are fixed once the project exists.</span>
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              name="clientId"
              label="Client"
              value={f.clientId}
              onChange={(e) => set("clientId")(e.target.value)}
              error={err("clientId")}
              options={[{ value: "", label: clients === null ? "Loading clients…" : "Choose a client" }, ...(clients ?? [])]}
            />
            <TextField
              name="code"
              label="Project code"
              className="[&_input]:font-mono"
              value={f.code}
              onChange={(e) => {
                setCodeTouched(true);
                set("code")(e.target.value.toUpperCase());
              }}
              error={err("code")}
              hint="Made from the name; you can change it until you save."
            />
          </div>
        )}
        <TextField name="externalKey" label="Jira project key" placeholder="e.g. KRT" value={f.externalKey} onChange={(e) => set("externalKey")(e.target.value.toUpperCase())} error={err("externalKey")} />
        <AreaField name="description" label="Description" placeholder="What the project delivers, in a sentence or two" value={f.description} onChange={set("description")} error={err("description")} />
        <Heading>Billing</Heading>
        <ChoiceField
          name="billable"
          label="Billing type"
          value={f.billable}
          onChange={set("billable")}
          options={[
            { value: "true", label: "Billable" },
            { value: "false", label: "Non-billable" },
          ]}
          hint="Billable hours count towards client income. New projects are not billable unless you choose it."
        />
      </div>
      <div role="tabpanel" id="panel-plan" aria-labelledby="step-plan" hidden={step !== "plan"} className="grid gap-4">
        <Heading>Dates</Heading>
        <div className="grid gap-4 sm:grid-cols-2">
          {editing ? (
            <p className="grid gap-1 text-[13px]">
              <span className="text-ac-fg">Start date</span>
              <span className="text-ac-fg-2">{formatDate(project!.startDate)} (fixed)</span>
            </p>
          ) : (
            <TextField name="startDate" type="date" label="Start date" value={f.startDate} onChange={(e) => set("startDate")(e.target.value)} error={err("startDate")} />
          )}
          <TextField name="endDate" type="date" label="End date" value={f.endDate} onChange={(e) => set("endDate")(e.target.value)} error={err("endDate")} hint="Leave empty for ongoing work" />
        </div>
        {editing ? (
          <ChoiceField name="status" label="Status" value={f.status} onChange={set("status")} options={statusChoices} />
        ) : (
          <p className="text-[12px] text-ac-muted">New projects start active; put one on hold or close it from Edit.</p>
        )}
        <Heading hint="Optional">Budget</Heading>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField name="estimatedHours" inputMode="decimal" label="Budgeted hours" placeholder="0" value={f.estimatedHours} onChange={(e) => set("estimatedHours")(e.target.value)} error={err("estimatedHours")} />
          <TextField name="warnAt" inputMode="numeric" label="Warn at (%)" value={f.warnAt} onChange={(e) => set("warnAt")(e.target.value)} error={err("warnAt")} hint="The budget shows a warning from here" />
        </div>
      </div>
      <div role="tabpanel" id="panel-ppl" aria-labelledby="step-ppl" hidden={step !== "ppl"} className="grid gap-4">
        <Heading>Ownership</Heading>
        {/* KL-81: the directory is searched; today's manager and the people on assignments stay listed. */}
        <PersonPicker
          api={api}
          name="managerEmployeeId"
          label="Project manager"
          findLabel="Find a manager"
          value={f.managerEmployeeId}
          onChange={(id) => set("managerEmployeeId")(id)}
          error={err("managerEmployeeId")}
          emptyLabel="No manager yet"
          keep={[...(project?.manager ? [{ value: project.manager.id, label: project.manager.displayName }] : []), ...(people ?? [])]}
        />
        <p className="text-[12px] text-ac-muted">Managers with project scope see and run only their own projects.</p>
        <p className="text-[12px] text-ac-muted">Assign people after creating the project; they can log time only between their assignment&apos;s dates.</p>
      </div>
    </Drawer>
  );
}

// ---- Client ----

export const INDUSTRIES = ["Retail", "Healthcare", "Insurance", "Logistics", "Banking", "Manufacturing", "Internal"];
const CLIENT_ORDER = ["name", "code", "industry", "city", "contactName", "contactRole", "contactEmail", "contactPhone", "billingAddress"];
const CLIENT_TEXT: Record<string, string> = {
  name: "Enter a client name of up to 200 characters.",
  code: "Use up to 20 capital letters, digits, - or _, starting with a letter or digit.",
  industry: "Keep the industry under 100 characters.",
  city: "Keep the city under 100 characters.",
  contactName: "Keep the name under 200 characters.",
  contactRole: "Keep the role under 100 characters.",
  contactEmail: "Enter a valid email.",
  contactPhone: "Enter a phone number: digits, spaces, brackets or hyphens, optionally starting with +.",
  billingAddress: "Keep the address under 1,000 characters.",
};

export function ClientForm({ api, client, onClose, onSaved }: { api: ApiClient; client?: Client; onClose: () => void; onSaved: (c: Client, created: boolean) => void }) {
  const editing = !!client;
  const [codeTouched, setCodeTouched] = useState(false);
  const [f, setF] = useState({
    name: client?.name ?? "",
    code: client?.code ?? "",
    industry: client?.industry ?? "",
    city: client?.city ?? "",
    contactName: client?.contactName ?? "",
    contactRole: client?.contactRole ?? "",
    contactEmail: client?.contactEmail ?? "",
    contactPhone: client?.contactPhone ?? "",
    billingAddress: client?.billingAddress ?? "",
    status: client?.status ?? "active",
  });
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A new request each time errors are shown; the focus moves once they are on screen.
  const [focusOn, setFocusOn] = useState<{ errors: Errors } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (focusOn) focusFirst(formRef.current, CLIENT_ORDER, focusOn.errors);
  }, [focusOn]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const show = (e: Errors) => (setErrors(e), setFocusOn({ errors: e }));

  async function save() {
    setProblem(null);
    const e = validateClient({ name: f.name, code: editing ? "" : f.code, contactEmail: f.contactEmail, contactPhone: f.contactPhone });
    if (Object.keys(e).length) return show(e);
    setErrors({});
    setBusy(true);
    const optional = ["industry", "city", "contactName", "contactRole", "contactEmail", "contactPhone", "billingAddress"] as const;
    let r;
    if (editing) {
      const body: Schemas["ClientPatch"] = { name: f.name.trim(), status: f.status as Schemas["ClientPatch"]["status"] };
      for (const k of optional) (body as Record<string, unknown>)[k] = orNull(f[k]);
      r = await updateClient(api, client!.id, client!.version, body);
    } else {
      const body: Record<string, string> = { name: f.name.trim() };
      if (f.code.trim()) body.code = f.code.trim();
      for (const k of optional) if (f[k].trim()) body[k] = f[k].trim();
      r = await createClientKeyed(api, body as Schemas["ClientCreate"]);
    }
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data, !editing);
    const out = refusal(
      r,
      (pointer) => (CLIENT_TEXT[pointer] ? CLIENT_TEXT[pointer] : undefined),
      (code) => (code === "duplicate_code" ? "Another client already uses this code." : undefined),
    );
    if (Object.keys(out.fields).length) show(out.fields);
    setProblem(out.problem);
  }

  const err = (k: string) => errors[k];
  const industries = f.industry && !INDUSTRIES.includes(f.industry) ? [...INDUSTRIES, f.industry] : INDUSTRIES;
  return (
    <Drawer
      title={editing ? `Edit ${client!.name}` : "Add client"}
      description="Clients group projects for reporting and invoices."
      busy={busy}
      submitLabel={editing ? "Save changes" : "Add client"}
      busyLabel={editing ? "Saving…" : "Adding…"}
      problem={problem}
      onClose={onClose}
      onSubmit={() => void save()}
      formRef={formRef}
    >
      <Heading>Company</Heading>
      <TextField
        name="name"
        label="Client name"
        placeholder="e.g. Kaveri Retail"
        value={f.name}
        onChange={(e) => setF((x) => ({ ...x, name: e.target.value, code: editing || codeTouched ? x.code : e.target.value.trim() ? codeFromName(e.target.value) : "" }))}
        error={err("name")}
      />
      {editing ? (
        <p className="text-[13px] text-ac-fg-2">
          Code <span className="font-mono">{client!.code}</span>
          <span className="block text-[12px] text-ac-muted">The code is fixed once the client exists.</span>
        </p>
      ) : (
        <TextField
          name="code"
          label="Client code"
          className="font-mono"
          value={f.code}
          onChange={(e) => {
            setCodeTouched(true);
            set("code")(e.target.value.toUpperCase());
          }}
          error={err("code")}
          hint="Made from the name; you can change it until you save."
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          name="industry"
          label="Industry"
          value={f.industry}
          onChange={(e) => set("industry")(e.target.value)}
          error={err("industry")}
          options={[{ value: "", label: "Choose industry" }, ...industries.map((i) => ({ value: i, label: i }))]}
        />
        <TextField name="city" label="City" placeholder="e.g. Chennai" value={f.city} onChange={(e) => set("city")(e.target.value)} error={err("city")} />
      </div>
      <Heading>Primary contact</Heading>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="contactName" label="Name" autoComplete="off" placeholder="Full name" value={f.contactName} onChange={(e) => set("contactName")(e.target.value)} error={err("contactName")} />
        <TextField name="contactRole" label="Role" placeholder="e.g. IT Director" value={f.contactRole} onChange={(e) => set("contactRole")(e.target.value)} error={err("contactRole")} />
        <TextField name="contactEmail" type="email" autoComplete="off" label="Email" placeholder="name@company.com" value={f.contactEmail} onChange={(e) => set("contactEmail")(e.target.value)} error={err("contactEmail")} />
        <TextField name="contactPhone" type="tel" autoComplete="off" label="Phone" placeholder="+91 …" value={f.contactPhone} onChange={(e) => set("contactPhone")(e.target.value)} error={err("contactPhone")} />
      </div>
      <Heading hint="Used on invoices">Address</Heading>
      <AreaField name="billingAddress" label="Billing address" placeholder="Street, area, city, PIN" value={f.billingAddress} onChange={set("billingAddress")} error={err("billingAddress")} />
      {editing && (
        <ChoiceField
          name="status"
          label="Status"
          value={f.status}
          onChange={set("status")}
          options={[
            { value: "active", label: "Active" },
            { value: "inactive", label: "Inactive" },
          ]}
          hint="New projects can be made only for active clients."
        />
      )}
    </Drawer>
  );
}

// ---- Assignments ----

export const ROLES = ["Developer", "Tech lead", "Frontend", "QA", "QA lead", "Designer", "Participant"];
const SHARES = ["25", "50", "75", "100"];
const ASSIGN_ORDER = ["employeeId", "projectId", "roleOnProject", "allocation", "billable", "startDate", "endDate"];
const ASSIGN_TEXT: Record<string, string> = {
  employeeId: "Choose a person in this company.",
  startDate: "Use a date within the project's dates.",
  endDate: "Use a date within the project's dates, on or after the start.",
  allocationPercent: "Use more than 0 and up to 100%.",
  roleOnProject: "Keep the role under 100 characters.",
};

const shareOptions = (current: string): Choice[] => [...SHARES, ...(current && !SHARES.includes(current) ? [current] : [])].map((s) => ({ value: s, label: `${s}%` }));
const roleOptions = (current: string): Choice[] => [
  { value: "", label: "Choose a role" },
  ...[...ROLES, ...(current && !ROLES.includes(current) ? [current] : [])].map((r) => ({ value: r, label: r })),
];

/** Assigns a person to a project; or, for people who may not, asks the help desk to (IMP-074). */
export function AssignForm({
  api,
  people,
  projects,
  request,
  initial,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  people: Choice[] | null;
  projects: Project[];
  /** Ask the help desk instead of assigning. */
  request: boolean;
  initial?: { employeeId?: string; projectId?: string; roleOnProject?: string };
  onClose: () => void;
  onSaved: (title: string, detail?: string) => void;
}) {
  const [f, setF] = useState({
    employeeId: initial?.employeeId ?? "",
    projectId: initial?.projectId ?? "",
    roleOnProject: initial?.roleOnProject ?? "",
    allocation: "",
    billable: initialBilling(projects, initial?.projectId),
    startDate: "",
    endDate: "",
  });
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The chosen person's "Name · code", for the messages and the help-desk request.
  const [who, setWho] = useState(() => (people ?? []).find((p) => p.value === initial?.employeeId)?.label ?? "");
  // A new request each time errors are shown; the focus moves once they are on screen.
  const [focusOn, setFocusOn] = useState<{ errors: Errors } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (focusOn) focusFirst(formRef.current, ASSIGN_ORDER, focusOn.errors);
  }, [focusOn]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const show = (e: Errors) => (setErrors(e), setFocusOn({ errors: e }));
  const open = projects.filter((p) => p.status !== "closed");
  const [billingTouched, setBillingTouched] = useState(false);
  /** Billing follows the project until it is chosen here (IMP-133 spec, point 9). */
  function pickProject(id: string) {
    setF((x) => ({ ...x, projectId: id, billable: billingTouched ? x.billable : initialBilling(projects, id) }));
  }

  async function save() {
    setProblem(null);
    const e = validateAssign(f);
    if (!request && !f.billable) e.billable = "Say whether the work is billable.";
    if (Object.keys(e).length) return show(e);
    setErrors({});
    const project = projects.find((p) => p.id === f.projectId)!;
    setBusy(true);
    if (request) {
      const [name, code] = who.split(" · ");
      const subject = `Assignment change: ${name} on ${project.name}`.slice(0, 150);
      const lines = [
        `Please assign ${name}${code ? ` (${code})` : ""} to ${project.name} (${project.code}) for ${client(project)}.`,
        `Share of their week: ${f.allocation}%, from ${formatDate(f.startDate)}${f.endDate ? ` to ${formatDate(f.endDate)}` : " until the project ends"}.`,
        f.roleOnProject ? `Role on the project: ${f.roleOnProject}.` : "",
      ].filter(Boolean);
      const r = await raiseTicket(api, { category: "hr", priority: "normal", subject, details: lines.join("\n") });
      setBusy(false);
      if (r.kind === "ok") return onSaved("Request sent", `HR will pick it up in the help desk${"number" in r.data ? ` as ${String((r.data as { number?: string }).number)}` : ""}.`);
      setProblem(refusal(r, () => undefined, () => undefined).problem);
      return;
    }
    const r = await createAssignmentKeyed(api, f.projectId, {
      employeeId: f.employeeId,
      startDate: f.startDate,
      ...(f.endDate ? { endDate: f.endDate } : {}),
      allocationPercent: f.allocation,
      billable: f.billable === "true",
      ...(f.roleOnProject ? { roleOnProject: f.roleOnProject } : {}),
    });
    setBusy(false);
    if (r.kind === "ok") return onSaved(`${who.split(" · ")[0] || "The person"} assigned to ${project.name}`, "They can log time between the assignment's dates.");
    const out = refusal(
      r,
      (pointer) => (pointer === "allocationPercent" ? "allocation" : ASSIGN_TEXT[pointer] ? pointer : undefined),
      assignmentConflict,
    );
    const fields: Errors = {};
    // Z-36 (D-26 (2), (3)): the project's start and the person's last working day in words.
    for (const [pointer, k] of Object.entries(out.fields)) fields[k] = (r.kind === "invalid" && assignmentFieldText(r.fields[pointer]!)) || ASSIGN_TEXT[pointer]!;
    if (Object.keys(fields).length) show(fields);
    setProblem(out.problem);
  }

  const err = (k: string) => errors[k];
  return (
    <Drawer
      title={request ? "Request an assignment change" : "Assign people to a project"}
      description={request ? "Sent to HR through the help desk." : "People can log time only between these dates."}
      busy={busy}
      submitLabel={request ? "Send request" : "Assign"}
      busyLabel={request ? "Sending…" : "Assigning…"}
      problem={problem}
      onClose={onClose}
      onSubmit={() => void save()}
      formRef={formRef}
    >
      <Heading>Who and where</Heading>
      <div className="grid gap-4 sm:grid-cols-2">
        {/* KL-81: the directory is searched; the people already on assignments stay listed. */}
        <div className="grid gap-4">
          <PersonPicker
            api={api}
            name="employeeId"
            label="Person"
            findLabel="Find a person"
            value={f.employeeId}
            onChange={(id, label) => {
              set("employeeId")(id);
              setWho(label ?? "");
            }}
            error={err("employeeId")}
            keep={people ?? []}
          />
        </div>
        <SelectField
          name="projectId"
          label="Project"
          value={f.projectId}
          onChange={(e) => pickProject(e.target.value)}
          error={err("projectId")}
          options={[{ value: "", label: "Choose a project" }, ...open.map((p) => ({ value: p.id, label: p.name }))]}
        />
      </div>
      <SelectField name="roleOnProject" label="Role on project" value={f.roleOnProject} onChange={(e) => set("roleOnProject")(e.target.value)} error={err("roleOnProject")} options={roleOptions(f.roleOnProject)} />
      <Heading>Allocation</Heading>
      <ChoiceField name="allocation" label="Share of their working week" value={f.allocation} onChange={set("allocation")} options={shareOptions("")} error={err("allocation")} />
      {!request && (
        <ChoiceField
          name="billable"
          label="Billing"
          value={f.billable}
          onChange={(v) => (setBillingTouched(true), set("billable")(v))}
          error={err("billable")}
          hint="Taken from the project; change it for this person if needed."
          options={[
            { value: "true", label: "Billable" },
            { value: "false", label: "Not billable" },
          ]}
        />
      )}
      <Heading>Dates</Heading>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="startDate" type="date" label="From" value={f.startDate} onChange={(e) => set("startDate")(e.target.value)} error={err("startDate")} />
        <TextField name="endDate" type="date" label="To" value={f.endDate} onChange={(e) => set("endDate")(e.target.value)} error={err("endDate")} hint="Empty follows the project end" />
      </div>
    </Drawer>
  );
}

const client = (p: Project) => p.client.name;
const initialBilling = (projects: Project[], id?: string) => {
  const p = id ? projects.find((x) => x.id === id) : undefined;
  return p ? String(p.billable) : "";
};

/** Changes an assignment's share, end, role and billing (its person, project and start are fixed). */
export function ChangeAssignmentForm({ api, assignment, onClose, onSaved }: { api: ApiClient; assignment: Assignment; onClose: () => void; onSaved: (a: Assignment) => void }) {
  const a = assignment;
  const [f, setF] = useState({
    allocation: String(Number(a.allocationPercent)),
    endDate: a.endDate ?? "",
    roleOnProject: a.roleOnProject ?? "",
    billable: String(a.billable),
  });
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    setProblem(null);
    const e = validateAssign({ employeeId: "x", projectId: "x", startDate: a.startDate, endDate: f.endDate, allocation: f.allocation });
    setErrors(e);
    if (Object.keys(e).length) return focusFirst(formRef.current, ASSIGN_ORDER, e);
    setBusy(true);
    const r = await updateAssignment(api, a.project.id, a.id, a.version, {
      allocationPercent: f.allocation,
      endDate: f.endDate || null,
      roleOnProject: f.roleOnProject || null,
      billable: f.billable === "true",
    });
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data);
    const out = refusal(
      r,
      (pointer) => (pointer === "allocationPercent" ? "allocation" : ASSIGN_TEXT[pointer] ? pointer : undefined),
      assignmentConflict,
    );
    const fields: Errors = {};
    // Z-36 (D-26 (2), (3)): the project's start and the person's last working day in words.
    for (const [pointer, k] of Object.entries(out.fields)) fields[k] = (r.kind === "invalid" && assignmentFieldText(r.fields[pointer]!)) || ASSIGN_TEXT[pointer]!;
    setErrors(fields);
    setProblem(out.problem);
  }

  return (
    <Drawer
      title={`Change ${a.employee.displayName} on ${a.project.name}`}
      description={`Assigned from ${formatDate(a.startDate)}. Changes apply to timesheets from today.`}
      busy={busy}
      submitLabel="Save changes"
      busyLabel="Saving…"
      problem={problem}
      onClose={onClose}
      onSubmit={() => void save()}
      formRef={formRef}
    >
      <SelectField name="roleOnProject" label="Role on project" value={f.roleOnProject} onChange={(e) => set("roleOnProject")(e.target.value)} error={errors.roleOnProject} options={roleOptions(f.roleOnProject)} />
      <ChoiceField name="allocation" label="Share of their working week" value={f.allocation} onChange={set("allocation")} options={shareOptions(f.allocation)} error={errors.allocation} />
      <ChoiceField
        name="billable"
        label="Billing"
        value={f.billable}
        onChange={set("billable")}
        options={[
          { value: "true", label: "Billable" },
          { value: "false", label: "Not billable" },
        ]}
      />
      <TextField name="endDate" type="date" label="To" value={f.endDate} onChange={(e) => set("endDate")(e.target.value)} error={errors.endDate} hint="Empty follows the project end" />
      <p className="text-[12px] text-ac-muted">Current share: {percent(a.allocationPercent)}.</p>
    </Drawer>
  );
}
