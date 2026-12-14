"use client";
// Payroll settings (PAY-007, PAY-003; PayrollSettings.dc.html; IMP-078, IMP-082): the pay
// schedule, statutory deductions and the default tax regime, then the salary components.
// The values are provisional defaults until the owner approves them (BR-PAY-003). Not drawn,
// because they are not built: statutory registrations, payslip templates and the pay date's
// non-working-day rule.
import { useEffect, useId, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import {
  Busy,
  buttonClass,
  cardClass,
  ErrorState,
  FormDialog,
  LoadingRows,
  primaryClass,
  SelectField,
  TextField,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  addComponent,
  components,
  getSettings,
  saveSettings,
  SETUP_WORDS,
  updateComponent,
  type SalaryComponent,
  type SettingsWrite,
} from "./payroll-client";

const PT = [
  ["", "None"],
  ["MH", "Maharashtra"],
  ["KA", "Karnataka"],
  ["TS", "Telangana"],
  ["TN-CHENNAI", "Tamil Nadu (Chennai)"],
  ["GJ", "Gujarat"],
  ["WB", "West Bengal (from October 2026)"],
] as const;
/** What each newer table was checked against (IMP-099; Codex review: say the scope where it is chosen). */
const PT_SCOPE: Partial<Record<string, string>> = {
  GJ: "The State's schedule (nil up to ₹12,000, ₹200 above). Municipal corporations collect in their own areas; that they use the same table was not verified.",
  WB: "Slabs from 1 October 2026. Earlier months are refused: the earlier schedule is not configured.",
};
const LWF = [
  ["", "None"],
  ["MH", "Maharashtra"],
  ["KA", "Karnataka"],
  ["TS", "Telangana"],
  ["TN", "Tamil Nadu"],
] as const;

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn(cardClass, "grid gap-4 p-5 shadow-sm")}>
      <div className="grid gap-1">
        <h2 id={id} className="text-[16px] font-semibold text-ac-fg">
          {title}
        </h2>
        <p className="text-[13px] text-ac-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

function Radios<T extends string>({ legend, name, value, options, onChange }: { legend: string; name: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-[13px] font-medium text-ac-fg">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, label]) => (
          <label
            key={v}
            className={cn(
              "flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-[13px] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ac-ring/50",
              value === v ? "border-ac-primary bg-ac-primary-soft text-ac-primary-soft-fg" : "border-ac-border bg-ac-card text-ac-fg",
            )}
          >
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="accent-ac-primary" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="grid gap-0.5">
      <label className="flex items-center gap-2.5 text-[13px] text-ac-fg">
        <input
          type="checkbox"
          checked={checked}
          aria-describedby={hint ? `${id}-h` : undefined}
          onChange={(e) => onChange(e.target.checked)}
          className="size-4 accent-ac-primary"
        />
        {label}
      </label>
      {hint && (
        <p id={`${id}-h`} className="pl-[26px] text-[12px] text-ac-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export function PayrollSettings({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {canManage && <SettingsForm api={api} />}
      <Components api={api} canManage={canManage} />
    </div>
  );
}

function SettingsForm({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  const [form, setForm] = useState<SettingsWrite | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (state.kind === "ok") {
      const { updatedAt: _u, ...rest } = state.data;
      void _u;
      setForm(rest);
    }
  }, [state]);

  if (state.kind === "loading" || (state.kind === "ok" && !form)) return <LoadingRows rows={3} label="Loading payroll settings" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const f = form!;
  const set = <K extends keyof SettingsWrite>(k: K, v: SettingsWrite[K]) => setForm({ ...f, [k]: v });

  async function save() {
    setBusy(true);
    setProblem(null);
    setSaved(null);
    const r = await saveSettings(api, f);
    setBusy(false);
    if (r.kind === "ok") return setSaved("Settings saved. They apply from the next computed run.");
    if (r.kind === "signed_out") return goToSignIn();
    setProblem(r.kind === "invalid" && r.fields.payDay ? "Choose a pay day from 1 to 31." : failMessage(r));
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void save();
      }}
      className="grid gap-5"
    >
      {state.data.updatedAt === null && (
        <p className="rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-3 py-2 text-[13px] text-ac-fg">
          These are provisional defaults; nothing is saved yet. Statutory values stay provisional until the owner approves them.
        </p>
      )}
      <Section title="Pay schedule" description="How one day's salary is worked out for loss of pay and mid-month joiners, and when salaries are paid.">
        <Radios
          legend="Payable days"
          name="basis"
          value={f.payableDaysBasis}
          onChange={(v) => set("payableDaysBasis", v)}
          options={[
            ["calendar", "Calendar days of the month"],
            ["fixed_26", "Fixed 26 days"],
            ["fixed_30", "Fixed 30 days"],
          ]}
        />
        <SelectField
          label="Pay day"
          className="max-w-[240px]"
          value={String(f.payDay)}
          onChange={(e) => set("payDay", Number(e.target.value))}
          hint="In a shorter month, the month's last day."
          options={Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1}` }))}
        />
      </Section>
      <Section title="Statutory deductions" description="Turn on what the company is registered for. Rates, ceilings and slabs come from the versioned statutory rules.">
        <Check label="Deduct provident fund (EPF)" checked={f.pfEnabled} onChange={(v) => set("pfEnabled", v)} hint="Employee 12% and employer share on PF wages, up to the wage ceiling." />
        <Check label="Deduct Employees' State Insurance (ESI)" checked={f.esiEnabled} onChange={(v) => set("esiEnabled", v)} hint="For employees whose monthly salary is within the ESI limit." />
        <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
          <SelectField label="Professional tax" value={f.ptCode ?? ""} onChange={(e) => set("ptCode", (e.target.value || null) as SettingsWrite["ptCode"])} options={PT.map(([value, label]) => ({ value, label }))} hint={PT_SCOPE[f.ptCode ?? ""]} />
          <SelectField label="Labour Welfare Fund" value={f.lwfState ?? ""} onChange={(e) => set("lwfState", (e.target.value || null) as SettingsWrite["lwfState"])} options={LWF.map(([value, label]) => ({ value, label }))} />
        </div>
      </Section>
      <Section title="Income tax" description="Used for everyone until tax declarations are built.">
        <Radios
          legend="Default tax regime"
          name="regime"
          value={f.defaultRegime}
          onChange={(v) => set("defaultRegime", v)}
          options={[
            ["new", "New regime"],
            ["old", "Old regime"],
          ]}
        />
      </Section>
      {problem && <ErrorState message={problem} />}
      {saved && (
        <p role="status" className="rounded-lg border border-ac-success/40 bg-ac-success-soft px-3 py-2 text-[13px] text-ac-fg">
          {saved}
        </p>
      )}
      <div className="flex justify-end">
        <button type="submit" className={primaryClass} disabled={busy}>
          <Busy busy={busy} label="Saving…">
            Save settings
          </Busy>
        </button>
      </div>
    </form>
  );
}

const WAGE_WORDS: Record<SalaryComponent["wageClass"], string> = { wages: "Counts", excluded: "Excluded", none: "—" };

function Components({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => components(api), [api]);
  const [editing, setEditing] = useState<SalaryComponent | "new" | null>(null);
  return (
    <Section title="Salary components" description="The earnings and deductions structures and one-time pay are built from. A code, its kind and its PF wage class never change.">
      {canManage && (
        <div>
          <button type="button" className={buttonClass} onClick={() => setEditing("new")}>
            <Plus aria-hidden="true" className="size-4" />
            Add component
          </button>
        </div>
      )}
      {state.kind === "loading" ? (
        <LoadingRows label="Loading components" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : (
        <div className="overflow-hidden rounded-lg border border-ac-border">
          <ScrollRegion label="Salary components table">
            <table aria-label="Salary components" className="w-full min-w-[680px] border-collapse text-[13px]">
              <thead className="border-b border-ac-border bg-ac-surface-2">
                <tr>
                  <th scope="col" className={thClass}>Code</th>
                  <th scope="col" className={thClass}>Name</th>
                  <th scope="col" className={thClass}>Kind</th>
                  <th scope="col" className={thClass}>PF wages</th>
                  <th scope="col" className={thClass}>Taxable</th>
                  <th scope="col" className={thClass}>Status</th>
                  {canManage && (
                    <th scope="col" className={thClass}>
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {state.data.map((c) => (
                  <tr key={c.id} className="border-b border-ac-border last:border-0">
                    <td className={cn(tdClass, "font-mono text-[12.5px]")}>{c.code}</td>
                    <td className={cn(tdClass, "font-semibold text-ac-fg")}>{c.name}</td>
                    <td className={tdClass}>{c.kind === "earning" ? "Earning" : "Deduction"}</td>
                    <td className={tdClass}>{WAGE_WORDS[c.wageClass]}</td>
                    <td className={tdClass}>{c.taxable ? "Yes" : "No"}</td>
                    <td className={tdClass}>{c.active ? "Active" : "Inactive"}</td>
                    {canManage && (
                      <td className={cn(tdClass, "text-right")}>
                        <button type="button" className={buttonClass} aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}>
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </div>
      )}
      {editing && (
        <ComponentDialog
          api={api}
          component={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </Section>
  );
}

function ComponentDialog({ api, component, onClose, onSaved }: { api: ApiClient; component: SalaryComponent | null; onClose: () => void; onSaved: () => void }) {
  const [code, setCode] = useState(component?.code ?? "");
  const [name, setName] = useState(component?.name ?? "");
  const [kind, setKind] = useState<SalaryComponent["kind"]>(component?.kind ?? "earning");
  const [wageClass, setWageClass] = useState<"wages" | "excluded">(component?.wageClass === "excluded" ? "excluded" : "wages");
  const [taxable, setTaxable] = useState(component?.taxable ?? true);
  const [active, setActive] = useState(component?.active ?? true);
  const [errors, setErrors] = useState<{ code?: string; name?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: typeof errors = {};
    if (!component && !/^[A-Z][A-Z0-9_]{0,19}$/.test(code)) e.code = "Give a code of capital letters and digits, up to 20.";
    if (!name.trim()) e.name = "Give the component a name.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const r = component
      ? await updateComponent(api, component.id, { name: name.trim(), taxable, active })
      : await addComponent(api, { code, name: name.trim(), kind, wageClass: kind === "deduction" ? "none" : wageClass, taxable });
    setBusy(false);
    if (r.kind === "ok") return onSaved();
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "conflict" && r.code === "code_taken") return setErrors({ code: SETUP_WORDS.code_taken });
    if (r.kind === "invalid") {
      if (r.fields.name) return setErrors({ name: "Give the component a name." });
      if (r.fields.code) return setErrors({ code: "Give a code of capital letters and digits, up to 20." });
    }
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={component ? `Edit ${component.code}` : "Add a salary component"}
      description={component ? "The code, kind and PF wage class stay as they are." : "Earnings count for PF wages or are excluded from them; deductions never count."}
      submitLabel={component ? "Save" : "Add component"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      {!component && (
        <TextField label="Code" value={code} error={errors.code} maxLength={20} autoCapitalize="characters" onChange={(e) => setCode(e.target.value.toUpperCase())} />
      )}
      <TextField label="Name" value={name} error={errors.name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      {!component && (
        <>
          <SelectField
            label="Kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as SalaryComponent["kind"])}
            options={[
              { value: "earning", label: "Earning" },
              { value: "deduction", label: "Deduction" },
            ]}
          />
          {kind === "earning" && (
            <SelectField
              label="PF wages"
              value={wageClass}
              hint="Basic and dearness allowance count; allowances such as HRA are excluded (Code on Wages test)."
              onChange={(e) => setWageClass(e.target.value as "wages" | "excluded")}
              options={[
                { value: "wages", label: "Counts as wages" },
                { value: "excluded", label: "Excluded from wages" },
              ]}
            />
          )}
        </>
      )}
      <Check label="Taxable" checked={taxable} onChange={setTaxable} />
      {component && <Check label="Active" checked={active} onChange={setActive} hint="An inactive component can't be added to structures or one-time pay." />}
    </FormDialog>
  );
}
