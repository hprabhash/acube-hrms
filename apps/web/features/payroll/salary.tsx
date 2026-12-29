"use client";
// Salary structures and employees' salaries (PAY-003, PAY-004; Salary.dc.html; IMP-078,
// IMP-082). Structures split a CTC into components, with a preview for any CTC. A structure
// records whether its CTC is the gross or holds the employer's PF, ESI and gratuity, which are then
// set aside before the gross is split (IMP-190; owner decision 2026-12-16 item 7). Each
// employee's salary is a revision from a date with a reason; revisions are never edited, and
// nobody records their own (the API refuses). Not drawn, because they are not built: positions
// a structure applies to, per-employee overrides and optional components, and CFO approval of
// out-of-range changes (BR-PAY-002, BR-APR-001 open; KL-101).
import { useMemo, useState } from "react";
import { Check, History, Plus, Trash2, Wallet } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  Busy,
  buttonClass,
  cardClass,
  EmptyState,
  NoMatch,
  ErrorState,
  FormDialog,
  IconTip,
  LoadingRows,
  primaryClass,
  SelectField,
  TabCount,
  TabIcon,
  tabClass,
  tabStripClass,
  TextField,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDate, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  addStructure,
  addStructureFromTemplate,
  bandWarning,
  bandWords,
  components,
  confirmCtcReview,
  ctcReview,
  type CtcReview,
  payrollEmployees,
  preview,
  recordSalary,
  salaries,
  salaryBand,
  SETUP_WORDS,
  structures,
  updateStructure,
  type PayrollEmployee,
  type SalaryComponent,
  type SalaryPreview,
  type SalaryStructure,
  type StructureWrite,
  type SalaryTemplateResult,
} from "./payroll-client";
import { money } from "./payroll-logic";

type Calc = SalaryStructure["lines"][number]["calc"];
type Basis = SalaryStructure["ctcBasis"];

/** What a structure's CTC stands for, in words (IMP-190). */
export const BASIS_WORDS: Record<Basis, string> = {
  gross: "CTC is the gross. The employer's PF, ESI and gratuity come on top.",
  with_employer_costs: "CTC includes the employer's PF, ESI where it applies, and gratuity. They are set aside first; the gross is the rest.",
};

/** A line's rule in words. On a structure whose CTC holds the employer's costs, percentages and the
 * balance are of the gross left after them (Basic 50% of gross, owner decision item 7). */
export function ruleWords(calc: Calc, value: string | null, basis: Basis = "gross"): string {
  const of = basis === "with_employer_costs" ? "gross" : "CTC";
  switch (calc) {
    case "fixed":
      return `${money(value ?? "0")} a month`;
    case "percent_ctc":
      return `${Number(value)}% of ${of}`;
    case "percent_basic":
      return `${Number(value)}% of Basic`;
    default:
      return `The rest of the ${of}`;
  }
}

/** Twelve times a monthly amount, exactly (in paise). */
const annual = (monthly: string) => {
  const p = Math.round(Number(monthly) * 100) * 12;
  return `${Math.floor(p / 100)}.${String(p % 100).padStart(2, "0")}`;
};

const CTC = /^\d{1,10}(\.\d{1,2})?$/;

export function SalaryStructures({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [tab, setTab] = useState<"structures" | "people" | "review">("structures");
  const [state, reload] = useLoad(() => structures(api), [api]);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div role="tablist" aria-label="Salary sections" className={tabStripClass}>
        {(
          [
            // UX-D-033 (Salary.dc.html L2456): the design's names, icons and the templates' count.
            ["structures", "Templates", "layers", state.kind === "ok" ? state.data.length : undefined],
            ["people", "Employees", "users", undefined],
            ...(canManage ? ([["review", "After a statutory change", "refresh", undefined]] as const) : []),
          ] as const
        ).map(([id, label, icon, n]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`stab-${id}`}
            aria-selected={tab === id}
            aria-controls={`spane-${id}`}
            onClick={() => setTab(id)}
            className={tabClass(tab === id)}
          >
            <TabIcon icon={icon} />
            {label}
            {n !== undefined && <TabCount n={n} />}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`spane-${tab}`} aria-labelledby={`stab-${tab}`}>
        {state.kind === "loading" ? (
          <LoadingRows label="Loading salary structures" />
        ) : state.kind !== "ok" ? (
          <ErrorState message={failMessage(state)} onRetry={reload} />
        ) : tab === "review" ? (
          <CtcReviewPanel api={api} />
        ) : tab === "structures" ? (
          <Structures api={api} canManage={canManage} list={state.data} reload={reload} />
        ) : (
          <People api={api} canManage={canManage} list={state.data} />
        )}
      </div>
    </div>
  );
}

function Structures({ api, canManage, list, reload }: { api: ApiClient; canManage: boolean; list: SalaryStructure[]; reload: () => void }) {
  const [pick, setPick] = useState<string | null>(null);
  const [editing, setEditing] = useState<SalaryStructure | "new" | null>(null);
  const [fromTemplate, setFromTemplate] = useState(false);
  const current = list.find((s) => s.id === pick) ?? list[0];
  return (
    <div className="grid gap-4">
      {canManage && (
        <div>
          <button type="button" className={primaryClass} onClick={() => setEditing("new")}>
            <Plus aria-hidden="true" className="size-4" />
            New structure
          </button>
          <button type="button" className={cn(buttonClass, "ml-2")} onClick={() => setFromTemplate(true)}>
            From the template
          </button>
        </div>
      )}
      {list.length === 0 || !current ? (
        <EmptyState title="No salary structures yet">{canManage ? "Add one to split a CTC into components." : "Payroll adds them."}</EmptyState>
      ) : (
        <div className="grid grid-cols-[260px_minmax(0,1fr)] gap-4 max-md:grid-cols-1">
          {/* UX-D-034 (Salary.dc.html L2466 sideLib, .slib): the library's header and count, a wallet
              tile, the name and a meta line for each, the selected one with a 3px primary bar. */}
          <nav aria-label="Templates" className={cn(cardClass, "flex min-w-0 flex-col self-start overflow-hidden rounded-xl")}>
            <div className="flex items-center gap-2.5 border-b border-ac-border px-5 py-4">
              <div className="min-w-0 flex-1">
                <h2 className="text-[15px] leading-5 font-semibold text-ac-fg">Templates</h2>
                <p className="mt-0.5 text-[12.5px] leading-[18px] text-ac-muted">Salary structures</p>
              </div>
              <span className="h-5 rounded-[10px] border border-ac-border bg-ac-surface-2 px-2 text-[11px] leading-[18px] font-semibold text-ac-fg-2 tabular-nums">{list.length}</span>
            </div>
            <ul aria-label="Structures" className="grid grid-cols-[minmax(0,1fr)] content-start gap-px px-2 pt-1.5 pb-2">
              {list.map((s) => {
                const on = s.id === current.id;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      aria-current={on ? "true" : undefined}
                      onClick={() => setPick(s.id)}
                      className={cn(
                        "relative flex w-full min-w-0 items-center gap-2.5 rounded-lg py-2 pr-1.5 pl-3 text-left text-ac-fg outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                        on
                          ? "bg-ac-primary-soft before:absolute before:top-[9px] before:bottom-[9px] before:left-0 before:w-[3px] before:rounded-r-[2px] before:bg-ac-primary"
                          : "hover:bg-ac-surface-2",
                      )}
                    >
                      <span aria-hidden="true" className="grid size-[26px] shrink-0 place-items-center rounded-[7px] bg-ac-surface-2 text-ac-fg-2">
                        <Wallet className="size-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-[13px]", on ? "font-semibold" : "font-medium")} title={s.name}>
                          {s.name}
                        </span>
                        <span className="mt-px block truncate text-[11.5px] text-ac-muted">
                          {s.lines.length} {s.lines.length === 1 ? "component" : "components"}
                        </span>
                      </span>
                      {!s.active && <span className="rounded bg-ac-surface-2 px-1.5 text-[11px] text-ac-muted">Inactive</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
          <StructureDetail key={current.id} api={api} structure={current} canManage={canManage} onEdit={() => setEditing(current)} />
        </div>
      )}
      {editing && (
        <StructureDialog
          api={api}
          structure={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(s) => {
            setEditing(null);
            setPick(s.id);
            reload();
          }}
        />
      )}
      {fromTemplate && (
        <TemplateDialog
          api={api}
          onClose={() => setFromTemplate(false)}
          onSaved={(id) => {
            setFromTemplate(false);
            setPick(id);
            reload();
          }}
        />
      )}
    </div>
  );
}

function StructureDetail({ api, structure, canManage, onEdit }: { api: ApiClient; structure: SalaryStructure; canManage: boolean; onEdit: () => void }) {
  const [ctc, setCtc] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SalaryPreview | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    if (!CTC.test(ctc.trim()) || Number(ctc) <= 0) return setError("Enter the annual CTC in rupees, above zero.");
    setBusy(true);
    setError(null);
    const r = await preview(api, { annualCtc: Number(ctc).toFixed(2), structureId: structure.id });
    setBusy(false);
    if (r.kind === "ok") return setResult(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    setResult(null);
    const code = r.kind === "invalid" ? (r.fields.annualCtc ?? r.fields.structureId) : undefined;
    setError((code && SETUP_WORDS[code]) || failMessage(r));
  }

  return (
    <section aria-label={structure.name} className={cn(cardClass, "grid content-start gap-4 p-5 shadow-sm")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2 className="text-[18px] font-semibold text-ac-fg">{structure.name}</h2>
          {structure.description && <p className="text-[13px] text-ac-muted">{structure.description}</p>}
          <p className="text-[13px] text-ac-fg">{BASIS_WORDS[structure.ctcBasis]}</p>
        </div>
        {canManage && (
          <button type="button" className={buttonClass} onClick={onEdit}>
            Edit structure
          </button>
        )}
      </div>
      <div className="overflow-hidden rounded-lg border border-ac-border">
        <table aria-label={`${structure.name}: components`} className="w-full border-collapse text-[13px]">
          <thead className="border-b border-ac-border bg-ac-surface-2">
            <tr>
              <th scope="col" className={thClass}>Component</th>
              <th scope="col" className={thClass}>Rule</th>
            </tr>
          </thead>
          <tbody>
            {structure.lines.map((l) => (
              <tr key={l.componentId} className="border-b border-ac-border last:border-0">
                <td className={cn(tdClass, "font-semibold text-ac-fg")}>{l.name}</td>
                <td className={tdClass}>{ruleWords(l.calc, l.value, structure.ctcBasis)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canManage && (
        <form
          noValidate
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void run();
          }}
        >
          <div className="flex flex-wrap items-end gap-2">
            <TextField label="Annual CTC (₹)" inputMode="decimal" value={ctc} error={error ?? undefined} onChange={(e) => setCtc(e.target.value)} className="w-[240px]" />
            <button type="submit" className={buttonClass} disabled={busy}>
              <Busy busy={busy} label="Working out the breakdown">
                Preview
              </Busy>
            </button>
          </div>
          {result && (
            <div className="overflow-hidden rounded-lg border border-ac-border">
              <table aria-label={`Preview for ${money(result.annualCtc)} a year`} className="w-full border-collapse text-[13px]">
                <thead className="border-b border-ac-border bg-ac-surface-2">
                  <tr>
                    <th scope="col" className={thClass}>Component</th>
                    <th scope="col" className={cn(thClass, "text-right")}>Monthly</th>
                    <th scope="col" className={cn(thClass, "text-right")}>Annual</th>
                  </tr>
                </thead>
                <tbody>
                  {result.lines.map((l) => (
                    <tr key={l.componentId} className="border-b border-ac-border">
                      <td className={tdClass}>{l.name}</td>
                      <td className={cn(tdClass, "text-right tabular-nums")}>{money(l.monthly)}</td>
                      <td className={cn(tdClass, "text-right tabular-nums")}>{money(annual(l.monthly))}</td>
                    </tr>
                  ))}
                  {result.ctcBasis === "with_employer_costs" && (
                    <>
                      {(
                        [
                          ["Monthly gross", result.monthlyGross, true],
                          ["Employer PF", result.employerPf, false],
                          ["Employer ESI", result.employerEsi, false],
                          ["Gratuity provision", result.gratuity, false],
                          ["Rounding (not paid)", result.rounding, false],
                        ] as const
                      ).map(([label, amount, strong]) => (
                        <tr key={label} className="border-b border-ac-border">
                          <th scope="row" className={cn(tdClass, "text-left", strong ? "font-semibold text-ac-fg" : "font-normal")}>
                            {label}
                          </th>
                          <td className={cn(tdClass, "text-right tabular-nums", strong && "font-semibold")}>{money(amount)}</td>
                          <td className={cn(tdClass, "text-right tabular-nums", strong && "font-semibold")}>{money(annual(amount))}</td>
                        </tr>
                      ))}
                    </>
                  )}
                  <tr>
                    <th scope="row" className={cn(tdClass, "text-left font-semibold text-ac-fg")}>
                      CTC
                    </th>
                    <td className={cn(tdClass, "text-right font-semibold tabular-nums")}>{money(result.monthlyCtc)}</td>
                    <td className={cn(tdClass, "text-right font-semibold tabular-nums")}>{money(result.annualCtc)}</td>
                  </tr>
                </tbody>
              </table>
              {result.ctcBasis === "with_employer_costs" && (
                <p className="border-t border-ac-border px-3 py-2 text-[12px] text-ac-muted">
                  By this month&apos;s provisional statutory values. A salary uses the values for the month it starts. EDLI and PF admin charges are not counted.
                </p>
              )}
            </div>
          )}
        </form>
      )}
    </section>
  );
}

type Line = { componentId: string; calc: Calc; value: string };

function StructureDialog({
  api,
  structure,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  structure: SalaryStructure | null;
  onClose: () => void;
  onSaved: (s: SalaryStructure) => void;
}) {
  const [comps] = useLoad(() => components(api), [api]);
  const [name, setName] = useState(structure?.name ?? "");
  const [description, setDescription] = useState(structure?.description ?? "");
  const [active, setActive] = useState(structure?.active ?? true);
  const [basis, setBasis] = useState<Basis>(structure?.ctcBasis ?? "gross");
  const [lines, setLines] = useState<Line[]>(
    structure?.lines.map((l) => ({ componentId: l.componentId, calc: l.calc, value: l.value ?? "" })) ?? [{ componentId: "", calc: "fixed", value: "" }],
  );
  const [errors, setErrors] = useState<{ name?: string; lines?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const earnings = useMemo(() => (comps.kind === "ok" ? comps.data.filter((c: SalaryComponent) => c.kind === "earning" && c.active) : []), [comps]);
  const setLine = (i: number, l: Partial<Line>) => setLines(lines.map((x, j) => (j === i ? { ...x, ...l } : x)));

  async function submit() {
    const e: typeof errors = {};
    if (!name.trim()) e.name = "Give the structure a name.";
    if (lines.length === 0) e.lines = "Add at least one line.";
    else if (lines.some((l) => !l.componentId)) e.lines = "Choose a component on every line.";
    else if (lines.some((l) => l.calc !== "balance" && !/^\d{1,10}(\.\d{1,2})?$/.test(l.value.trim())))
      e.lines = "Give every line except the balance a number with up to two decimal places.";
    setErrors(e);
    if (Object.keys(e).length) return;
    const body: StructureWrite = {
      name: name.trim(),
      description: description.trim() || null,
      active,
      ...(structure ? {} : { ctcBasis: basis }),
      lines: lines.map((l) => ({ componentId: l.componentId, calc: l.calc, value: l.calc === "balance" ? null : l.value.trim() })),
    };
    setBusy(true);
    setProblem(null);
    const r = structure ? await updateStructure(api, structure.id, body) : await addStructure(api, body);
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "conflict" && r.code === "name_taken") return setErrors({ name: SETUP_WORDS.name_taken });
    if (r.kind === "invalid") {
      const [field, code] = Object.entries(r.fields)[0] ?? [];
      if (field === "name") return setErrors({ name: "Give the structure a name." });
      const at = field?.match(/^lines\/(\d+)/);
      const words =
        basis === "with_employer_costs" && code === "no_basic"
          ? "A CTC that holds the employer's costs needs a BASIC line that is not itself a percentage of basic: the gratuity provision is on it."
          : code && SETUP_WORDS[code];
      return setProblem(`${at ? `Line ${Number(at[1]) + 1}: ` : ""}${words || "Check the lines."}`);
    }
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={structure ? `Edit ${structure.name}` : "New salary structure"}
      description="Fixed amounts and percentages of CTC are worked out first, then percentages of Basic; one balance line takes the rest. Salaries already recorded keep their amounts."
      submitLabel="Save structure"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Name" value={name} error={errors.name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <TextField label="Description (optional)" value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} />
      {structure ? (
        <p className="text-[13px] text-ac-muted">{BASIS_WORDS[structure.ctcBasis]} This is fixed once the structure exists.</p>
      ) : (
        <SelectField
          label="What the CTC covers"
          value={basis}
          onChange={(e) => setBasis(e.target.value as Basis)}
          hint="Fixed once the structure is saved. With the employer's costs, the structure needs a BASIC line and a balance line."
          options={[
            { value: "gross", label: "The gross only" },
            { value: "with_employer_costs", label: "Gross and the employer's PF, ESI and gratuity" },
          ]}
        />
      )}
      {structure && (
        <label className="flex items-center gap-2.5 text-[13px] text-ac-fg">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-4 accent-ac-primary" />
          Active
        </label>
      )}
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-[13px] font-medium text-ac-fg">Lines</legend>
        {comps.kind === "loading" ? (
          <LoadingRows rows={1} label="Loading components" />
        ) : comps.kind !== "ok" ? (
          <p role="alert" className="text-[13px] text-ac-error">
            Components could not be loaded. {failMessage(comps)}
          </p>
        ) : (
          lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto] items-end gap-2 max-sm:grid-cols-1">
              <SelectField
                label={`Component ${i + 1}`}
                value={l.componentId}
                onChange={(e) => setLine(i, { componentId: e.target.value })}
                options={[{ value: "", label: "Choose" }, ...earnings.map((c) => ({ value: c.id, label: c.name }))]}
              />
              <SelectField
                label={`Rule ${i + 1}`}
                value={l.calc}
                onChange={(e) => setLine(i, { calc: e.target.value as Calc })}
                options={[
                  { value: "fixed", label: "Fixed ₹ a month" },
                  { value: "percent_ctc", label: "% of CTC" },
                  { value: "percent_basic", label: "% of Basic" },
                  { value: "balance", label: "The rest (balance)" },
                ]}
              />
              {l.calc === "balance" ? (
                <span className="pb-2.5 text-[12px] text-ac-muted">No value</span>
              ) : (
                <TextField label={`Value ${i + 1}`} inputMode="decimal" value={l.value} onChange={(e) => setLine(i, { value: e.target.value })} />
              )}
              <IconTip tip={`Remove line ${i + 1}`}>
                <button type="button" className={buttonClass} aria-label={`Remove line ${i + 1}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden="true" className="size-4" />
                </button>
              </IconTip>
            </div>
          ))
        )}
        {errors.lines && <p className="text-[12px] text-ac-error">{errors.lines}</p>}
        <div>
          <button type="button" className={buttonClass} onClick={() => setLines([...lines, { componentId: "", calc: "fixed", value: "" }])}>
            <Plus aria-hidden="true" className="size-4" />
            Add line
          </button>
        </div>
      </fieldset>
    </FormDialog>
  );
}

const STATUS_WORDS: Record<PayrollEmployee["status"], string> = { probation: "Probation", active: "Active", on_notice: "On notice", exited: "Exited" };

function People({ api, canManage, list }: { api: ApiClient; canManage: boolean; list: SalaryStructure[] }) {
  const [state, reload] = useLoad(() => payrollEmployees(api), [api]);
  const [query, setQuery] = useState("");
  const [recording, setRecording] = useState<PayrollEmployee | null>(null);
  const [history, setHistory] = useState<PayrollEmployee | null>(null);
  if (state.kind === "loading") return <LoadingRows label="Loading employees" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const q = query.trim().toLowerCase();
  const shown = q ? state.data.filter((p) => `${p.name} ${p.code} ${p.branch ?? ""}`.toLowerCase().includes(q)) : state.data;
  return (
    <div className="grid gap-3">
      <TextField label="Find an employee" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, code or branch" className="max-w-[360px]" />
      {shown.length === 0 ? (
        <section className={cn(cardClass, "overflow-hidden")}>
          <NoMatch title="No one matches">Try another name or code.</NoMatch>
        </section>
      ) : (
        <section className={cn(cardClass, "overflow-hidden")}>
          <ScrollRegion label="Employees' salaries table">
            <table aria-label="Employees' salaries" className="w-full min-w-[900px] border-collapse text-[13px]">
              <thead className="border-b border-ac-border bg-ac-surface-2">
                <tr>
                  <th scope="col" className={thClass}>Employee</th>
                  <th scope="col" className={thClass}>Status</th>
                  <th scope="col" className={thClass}>Structure</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Annual CTC</th>
                  <th scope="col" className={thClass}>From</th>
                  <th scope="col" className={thClass}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id} className="border-b border-ac-border last:border-0">
                    <td className={tdClass}>
                      <span className="grid">
                        <span className="font-semibold text-ac-fg">{p.name}</span>
                        <span className="text-[12px] text-ac-muted">
                          {p.code}
                          {p.branch ? ` · ${p.branch}` : ""}
                        </span>
                      </span>
                    </td>
                    <td className={tdClass}>{STATUS_WORDS[p.status]}</td>
                    <td className={tdClass}>{p.salary ? p.salary.structure.name : <span className="text-ac-muted">No salary recorded</span>}</td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>{p.salary ? money(p.salary.annualCtc) : "—"}</td>
                    <td className={tdClass}>{p.salary ? formatDate(p.salary.effectiveFrom) : "—"}</td>
                    <td className={cn(tdClass, "text-right")}>
                      <span className="inline-flex gap-2">
                        <IconTip tip={`Salary history of ${p.name}`}>
                          <button type="button" className={buttonClass} aria-label={`Salary history of ${p.name}`} onClick={() => setHistory(p)}>
                            <History aria-hidden="true" className="size-4" />
                          </button>
                        </IconTip>
                        {canManage && p.status !== "exited" && (
                          <button type="button" className={buttonClass} aria-label={`Revise the salary of ${p.name}`} onClick={() => setRecording(p)}>
                            Revise
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </section>
      )}
      {recording && (
        <RevisionDialog
          api={api}
          person={recording}
          structures={list.filter((s) => s.active)}
          onClose={() => setRecording(null)}
          onSaved={(from) => {
            toasts.success({ title: "Salary recorded", description: `Salary recorded for ${recording.name} from ${formatDate(from)}.` });
            setRecording(null);
            reload();
          }}
        />
      )}
      {history && <HistoryDialog api={api} person={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

const today = () => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

function RevisionDialog({
  api,
  person,
  structures: options,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  person: PayrollEmployee;
  structures: SalaryStructure[];
  onClose: () => void;
  onSaved: (from: string) => void;
}) {
  const [structureId, setStructureId] = useState(person.salary?.structure.id && options.some((s) => s.id === person.salary!.structure.id) ? person.salary.structure.id : (options[0]?.id ?? ""));
  const [ctc, setCtc] = useState("");
  // Z-41b: the person's grade band, a warning only (never a refusal).
  const [bandState] = useLoad(() => salaryBand(api, person.id), [api, person.id]);
  const band = bandState.kind === "ok" ? bandState.data : null;
  const warning = bandWarning(ctc, band);
  const [from, setFrom] = useState(person.salary ? today() : person.joiningDate);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ structureId?: string; ctc?: string; from?: string; reason?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: typeof errors = {};
    if (!structureId) e.structureId = "Choose a structure.";
    if (!CTC.test(ctc.trim()) || Number(ctc) <= 0) e.ctc = "Enter the annual CTC in rupees, above zero.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) e.from = "Choose the date it applies from.";
    else if (from < person.joiningDate) e.from = SETUP_WORDS.before_joining;
    if (reason.trim().length < 3) e.reason = "Say why the salary changes.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const r = await recordSalary(api, person.id, { structureId, annualCtc: Number(ctc).toFixed(2), effectiveFrom: from, reason: reason.trim() });
    setBusy(false);
    if (r.kind === "ok") return onSaved(from);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "conflict" && r.code === "revision_exists") return setErrors({ from: SETUP_WORDS.revision_exists });
    if (r.kind === "invalid") {
      const f = r.fields;
      const next = {
        from: f.effectiveFrom ? (SETUP_WORDS[f.effectiveFrom] ?? "Choose the date it applies from.") : undefined,
        ctc: f.annualCtc ? (SETUP_WORDS[f.annualCtc] ?? "Enter the annual CTC in rupees, above zero.") : undefined,
        structureId: f.structureId ? (SETUP_WORDS[f.structureId] ?? "Choose a structure.") : undefined,
        reason: f.reason ? "Say why the salary changes." : undefined,
      };
      if (Object.values(next).some(Boolean)) return setErrors(next);
    }
    if (r.kind === "forbidden") return setProblem("You can't record your own salary, or you don't have permission to record salaries.");
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Salary revision for ${person.name}`}
      description="Split by the structure from the date given. A revision is never edited; a later one replaces it."
      submitLabel="Save revision"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      {options.length === 0 ? (
        <p role="alert" className="text-[13px] text-ac-error">
          There is no active salary structure. Add one first.
        </p>
      ) : (
        <SelectField label="Structure" value={structureId} error={errors.structureId} onChange={(e) => setStructureId(e.target.value)} options={options.map((s) => ({ value: s.id, label: s.name }))} />
      )}
      <TextField label="Annual CTC (₹)" inputMode="decimal" value={ctc} error={errors.ctc} onChange={(e) => setCtc(e.target.value)} />
      {band?.ctcMin && band.ctcMax && (
        <p className="text-[12px] text-ac-muted">
          Grade {band.gradeCode} {band.gradeName}: {bandWords(band.ctcMin, band.ctcMax)} a year.
        </p>
      )}
      {warning && (
        <p role="status" className="rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-3 py-2 text-[13px] text-ac-fg">
          {warning}
        </p>
      )}
      <TextField label="Effective from" type="date" value={from} min={person.joiningDate} error={errors.from} onChange={(e) => setFrom(e.target.value)} />
      <TextField label="Reason (shown in the audit log)" value={reason} error={errors.reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
    </FormDialog>
  );
}

function HistoryDialog({ api, person, onClose }: { api: ApiClient; person: PayrollEmployee; onClose: () => void }) {
  const [state, reload] = useLoad(() => salaries(api, person.id), [api, person.id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[680px]">
        <DialogTitle>Salary history of {person.name}</DialogTitle>
        <DialogDescription>Every revision, newest first. Opening this is recorded in the audit log.</DialogDescription>
        {state.kind === "loading" ? (
          <LoadingRows rows={2} label="Loading salary history" />
        ) : state.kind !== "ok" ? (
          <ErrorState message={failMessage(state)} onRetry={reload} />
        ) : state.data.length === 0 ? (
          <EmptyState title="No salary recorded" />
        ) : (
          <ScrollRegion label="Salary history table">
            <table aria-label="Salary history" className="w-full min-w-[660px] border-collapse text-[13px]">
              <thead className="border-b border-ac-border bg-ac-surface-2">
                <tr>
                  <th scope="col" className={thClass}>From</th>
                  <th scope="col" className={thClass}>Structure</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Annual CTC</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Monthly CTC</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Monthly gross</th>
                  <th scope="col" className={thClass}>Reason</th>
                </tr>
              </thead>
              <tbody>
                {state.data.map((s) => (
                  <tr key={s.id} className="border-b border-ac-border last:border-0">
                    <td className={tdClass}>{formatDate(s.effectiveFrom)}</td>
                    <td className={tdClass}>{s.structure.name}</td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>{money(s.annualCtc)}</td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>{money(s.monthlyCtc)}</td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>{money(s.monthlyGross)}</td>
                    <td className={tdClass}>{s.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A structure from the payroll settings' template (IMP-163; owner decision 2026-12-16 item 7):
 * Basic of gross, HRA of Basic, Special allowance the balance. With a monthly gross, the server
 * shows the split and the CTC with the employer's PF and gratuity. */
function TemplateDialog({ api, onClose, onSaved }: { api: ApiClient; onClose: () => void; onSaved: (id: string) => void }) {
  const [name, setName] = useState("");
  const [gross, setGross] = useState("");
  const [errors, setErrors] = useState<{ name?: string; gross?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<SalaryTemplateResult | null>(null);

  // The list reloads when the dialog closes, so the breakdown stays in view until then.
  const close = () => (done ? onSaved(done.structure.id) : onClose());

  async function submit() {
    if (done) return close();
    const e: typeof errors = {};
    if (!name.trim()) e.name = "Give the structure a name.";
    if (gross.trim() && (!CTC.test(gross.trim()) || Number(gross) <= 0)) e.gross = "Give the monthly gross in rupees, above zero.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const r = await addStructureFromTemplate(api, gross.trim() ? { name: name.trim(), monthlyGross: gross.trim() } : { name: name.trim() });
    setBusy(false);
    if (r.kind === "ok") return setDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "conflict" && r.code === "name_taken") return setErrors({ name: SETUP_WORDS.name_taken });
    if (r.kind === "invalid" && r.fields.monthlyGross) return setErrors({ gross: "Give the monthly gross in rupees, above zero." });
    setProblem((r.kind === "conflict" && r.code ? SETUP_WORDS[r.code] : undefined) ?? failMessage(r));
  }

  const b = done?.breakdown;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && close()}
      title="A structure from the template"
      description="Built from the template in Payroll settings: Basic a share of gross, HRA a share of Basic, Special allowance the rest. A later change to the template builds new structures only. Provisional values."
      submitLabel={done ? "Done" : "Add structure"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      {!done ? (
        <>
          <TextField label="Name" value={name} error={errors.name} maxLength={80} onChange={(e) => setName(e.target.value)} required />
          <TextField
            label="Monthly gross to show (₹, optional)"
            inputMode="decimal"
            value={gross}
            error={errors.gross}
            hint="Shows the month's split and the CTC with the employer's PF, ESI and gratuity."
            onChange={(e) => setGross(e.target.value)}
          />
        </>
      ) : (
        <div role="status" className="grid gap-2 text-[13px] text-ac-fg">
          <p>
            Added {done.structure.name}: Basic {Number(done.template.basicPercent)}% of gross, HRA {Number(done.template.hraPercent)}% of Basic
            {done.template.metro ? " (metro rate)" : ""}, Special allowance the balance.
          </p>
          {b && (
            <dl className="grid grid-cols-[auto_auto] justify-start gap-x-6 gap-y-1">
              <dt className="text-ac-muted">Monthly gross</dt>
              <dd className="text-right tabular-nums">{money(b.monthlyGross)}</dd>
              <dt className="text-ac-muted">Basic</dt>
              <dd className="text-right tabular-nums">{money(b.basic)}</dd>
              <dt className="text-ac-muted">HRA</dt>
              <dd className="text-right tabular-nums">{money(b.hra)}</dd>
              <dt className="text-ac-muted">Special allowance</dt>
              <dd className="text-right tabular-nums">{money(b.special)}</dd>
              <dt className="text-ac-muted">Employer PF</dt>
              <dd className="text-right tabular-nums">{money(b.employerPf)}</dd>
              <dt className="text-ac-muted">Employer ESI</dt>
              <dd className="text-right tabular-nums">{money(b.employerEsi)}</dd>
              <dt className="text-ac-muted">Gratuity provision</dt>
              <dd className="text-right tabular-nums">{money(b.gratuity)}</dd>
              <dt className="font-semibold">CTC a month</dt>
              <dd className="text-right font-semibold tabular-nums">{money(b.monthlyCtc)}</dd>
              <dt className="font-semibold">CTC a year</dt>
              <dd className="text-right font-semibold tabular-nums">{money(b.annualCtc)}</dd>
            </dl>
          )}
          <p className="text-[12px] text-ac-muted">
            {done.structure.ctcBasis === "with_employer_costs"
              ? "A salary recorded on this structure sets aside the employer's PF, ESI where it applies, and gratuity from its CTC; the gross is the rest. Record the CTC."
              : "Employer costs are not counted in CTC in Payroll settings, so a salary recorded on this structure splits its whole CTC as the gross."}
          </p>
        </div>
      )}
    </FormDialog>
  );
}
/** CTC salaries after a statutory change (Z-24; owner decision D-16b). A CTC that holds the
 * employer's costs stays fixed when a ceiling or rate changes, so the gross it leaves changes.
 * Payroll reviews the salaries the change would revise, picks whom to revise, and confirms in one
 * step; anyone left out keeps their gross. The API recomputes the list and refuses a stale one. */
function CtcReviewPanel({ api }: { api: ApiClient }) {
  const [date, setDate] = useState(today());
  const [review, setReview] = useState<CtcReview | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState("");
  // UX-F-047: a refusal shows by the button that was pressed (Review, or Revise under the table).
  const [error, setErrorAt] = useState<{ at: "review" | "confirm"; text: string } | null>(null);
  const [busy, setBusyAt] = useState<"" | "review" | "confirm">("");
  const setError = (text: string | null, at: "review" | "confirm" = "confirm") => setErrorAt(text ? { at, text } : null);

  async function load() {
    setBusyAt("review");
    setError(null);
    const r = await ctcReview(api, date);
    setBusyAt("");
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      setReview(null);
      return setError(failMessage(r), "review");
    }
    setReview(r.data);
    setPicked(new Set(r.data.data.filter((x) => !x.own).map((x) => x.employee.id)));
  }

  async function confirm() {
    if (!review) return;
    if (reason.trim().length < 3) return setError("Say why the salaries change.");
    setBusyAt("confirm");
    setError(null);
    const r = await confirmCtcReview(api, { effectiveFrom: review.effectiveFrom, reason: reason.trim(), employees: [...picked] });
    setBusyAt("");
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "conflict" && r.code === "review_changed") return setError("The salaries to revise have changed since the review. Review them again.");
    if (r.kind !== "ok") return setError(failMessage(r));
    toasts.success({ title: "Salaries revised", description: `${salariesWord(r.data.revised)} revised from ${formatDate(review.effectiveFrom)}. Anyone left out keeps their gross.` });
    setReview(null);
    setReason("");
  }

  function toggle(id: string) {
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  return (
    <div className="grid gap-4">
      <p className="text-[13px] text-ac-fg">
        A CTC that includes the employer&apos;s PF, ESI and gratuity stays fixed when a statutory ceiling or rate changes, so the gross it leaves
        changes. Review the salaries a change would revise, choose whom to revise, and confirm. Anyone you leave out keeps their gross; their CTC
        rises to cover the new costs. Take-home is the gross less the employee&apos;s PF and ESI, before professional tax and income tax.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="The change takes effect on" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="max-w-[220px]" />
        <button type="button" className={buttonClass} onClick={load} disabled={busy !== "" || !date}>
          <Busy busy={busy === "review"} label="Reviewing the salaries">
            Review
          </Busy>
        </button>
      </div>
      {error?.at === "review" && (
        <p role="alert" className="text-[13px] text-ac-error">
          {error.text}
        </p>
      )}
      {review &&
        (review.data.length === 0 ? (
          <EmptyState title={`No CTC salary changes from ${formatDate(review.effectiveFrom)}.`}>The rules from that date leave every CTC salary&apos;s gross as it is.</EmptyState>
        ) : (
          <>
            <section className={cn(cardClass, "overflow-hidden")}>
              <ScrollRegion label="CTC salaries table">
                <table aria-label={`CTC salaries the change would revise from ${formatDate(review.effectiveFrom)}`} className="w-full min-w-[960px] border-collapse text-[13px]">
                  <thead className="border-b border-ac-border bg-ac-surface-2">
                    <tr>
                      <th scope="col" className={thClass}>Revise</th>
                      <th scope="col" className={thClass}>Employee</th>
                      <th scope="col" className={cn(thClass, "text-right")}>Annual CTC</th>
                      <th scope="col" className={cn(thClass, "text-right")}>Gross now</th>
                      <th scope="col" className={cn(thClass, "text-right")}>Gross after</th>
                      <th scope="col" className={cn(thClass, "text-right")}>Take-home now</th>
                      <th scope="col" className={cn(thClass, "text-right")}>Take-home after</th>
                      <th scope="col" className={cn(thClass, "text-right")}>CTC if left out</th>
                    </tr>
                  </thead>
                  <tbody>
                    {review.data.map((x) => (
                      <tr key={x.employee.id} className="border-b border-ac-border last:border-0">
                        <td className={tdClass}>
                          <input
                            type="checkbox"
                            aria-label={`Revise ${x.employee.displayName}`}
                            className="size-4 accent-ac-primary"
                            checked={picked.has(x.employee.id)}
                            disabled={x.own}
                            onChange={() => toggle(x.employee.id)}
                          />
                        </td>
                        <td className={tdClass}>
                          <span className="grid">
                            <span className="font-semibold text-ac-fg">{x.employee.displayName}</span>
                            <span className="text-[12px] text-ac-muted">
                              {x.employee.employeeCode} · from {formatDate(x.effectiveFrom)}
                            </span>
                            {x.own && <span className="text-[12px] text-ac-muted">Your own salary</span>}
                          </span>
                        </td>
                        <td className={cn(tdClass, "text-right tabular-nums")}>{money(x.annualCtc)}</td>
                        <td className={cn(tdClass, "text-right tabular-nums")}>{money(x.currentGross)}</td>
                        <td className={cn(tdClass, "text-right tabular-nums")}>{money(x.newGross)}</td>
                        <td className={cn(tdClass, "text-right tabular-nums")}>{money(x.currentTakeHome)}</td>
                        <td className={cn(tdClass, "text-right tabular-nums")}>{money(x.newTakeHome)}</td>
                        <td className={cn(tdClass, "text-right tabular-nums")}>{money(x.ctcIfUnchanged)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            </section>
            <div className="flex flex-wrap items-end gap-3">
              <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="PF wage ceiling raised" className="max-w-[360px]" />
              <button type="button" className={primaryClass} onClick={confirm} disabled={busy !== "" || picked.size === 0}>
                <Busy busy={busy === "confirm"} label="Revising the salaries" icon={Check}>
                  Revise {salariesWord(picked.size)}
                </Busy>
              </button>
            </div>
            {error?.at === "confirm" && (
              <p role="alert" className="text-[13px] text-ac-error">
                {error.text}
              </p>
            )}
          </>
        ))}
    </div>
  );
}

const salariesWord = (n: number) => `${n} ${n === 1 ? "salary" : "salaries"}`;
