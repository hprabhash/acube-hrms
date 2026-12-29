"use client";
// Payroll settings (PAY-007, PAY-003; PayrollSettings.dc.html; IMP-078, IMP-082, IMP-163): the pay
// schedule with the pay date rule, inputs cutoff and rounding, the salary structure template,
// statutory deductions and the default tax regime, then the salary components. The values are
// provisional defaults until the owner's CA confirms them (owner decisions 2026-12-16 items 7, 8,
// F3; BR-PAY-002, BR-PAY-003); the payroll area's source and an org admin's lock (IMP-152) show
// here, then the CTC band of each grade (Z-41b; pay data, so payroll settings managers only). The
// statutory registrations come first, read-only from the company's legal details (D-77, UX-D-028);
// they are changed in organisation settings. The payslip template has its own page (UX-D-027,
// /payroll/settings/payslip-template), linked from the header like loans and reimbursements.
import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { Lock, Plus, Save, Search } from "lucide-react";
import { RadioGroup } from "@/components/app/radio-group";
import type { ApiClient } from "@acube/api-client";
import {
  Busy,
  buttonClass,
  cardClass,
  ErrorState,
  FormDialog,
  inputClass,
  LoadingRows,
  primaryClass,
  SelectField,
  TextField,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { getLegalDetails, type LegalDetails } from "@/features/organization/legal-details-client";
import { lockLine } from "@/features/policy-settings/policy-settings-logic";
import { useDated } from "@/features/policy-settings/apply-from";
import { cutoffWords, cycleErrors, payDateWords, templateLine, type CycleField } from "./pay-cycle-logic";
import {
  addComponent,
  bandWords,
  clearGradeBand,
  components,
  gradeBands,
  setGradeBand,
  type GradeBand,
  getSettings,
  saveSettings,
  SETUP_WORDS,
  updateComponent,
  type PayrollSettingsData,
  type SalaryComponent,
} from "./payroll-client";
import { plainSource } from "@/lib/plain-source";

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

export function PayrollSettings({ api, canManage, today }: { api: ApiClient; canManage: boolean; today?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {canManage && <Registrations api={api} />}
      {canManage && <SettingsForm api={api} today={today} />}
      <Components api={api} canManage={canManage} />
      {canManage && <GradeBands api={api} />}
    </div>
  );
}

/** The registrations payslips, challans and returns print, in the design's order. */
const REGISTRATIONS: [keyof LegalDetails, string][] = [
  ["epfEstablishmentCode", "EPF establishment code"],
  ["esiEmployerCode", "ESI employer code"],
  ["ptRegistration", "Professional tax registration"],
  ["lwfRegistration", "Labour Welfare Fund registration"],
  ["shopsActRegistration", "Shops and establishments registration"],
  ["pan", "PAN"],
  ["tan", "TAN"],
  ["gstin", "GSTIN"],
];

/** Statutory registrations (D-77, UX-D-028): read-only here; an organisation administrator changes them. */
function Registrations({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => getLegalDetails(api), [api]);
  return (
    <Section title="Statutory registrations" description="The company's registration numbers, printed on payslips, challans and returns. Branch registrations are kept with each branch.">
      {state.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading the registrations" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-[13px] max-sm:grid-cols-1 lg:grid-cols-4">
            {REGISTRATIONS.map(([key, label]) => {
              const value = state.data[key] as string | null;
              return (
                <div key={key} className="grid min-w-0 gap-0.5">
                  <dt className="text-[12px] text-ac-muted">{label}</dt>
                  <dd className={cn("break-all", value ? "font-mono text-[12px] text-ac-fg" : "text-ac-muted")}>{value || "Not set"}</dd>
                </div>
              );
            })}
          </dl>
          {state.data.canChange ? (
            <p className="text-[13px]">
              <Link href="/admin/settings/organisation" className="font-medium text-ac-link underline-offset-2 hover:underline">
                Change in organisation settings
              </Link>
            </p>
          ) : (
            <p className="text-[12px] text-ac-muted">An organisation administrator changes them in organisation settings.</p>
          )}
        </>
      )}
    </Section>
  );
}

type Form = Omit<PayrollSettingsData, "updatedAt" | "gratuityPeakHeadcount">;

/** Whose gratuity rules apply (Z-22b; research 2026-12-14 section 8). */
const GRATUITY_RULES: [Form["gratuityRules"], string][] = [
  ["central", "Central rules (central sphere, or branches in more than one state)"],
  ["maharashtra", "Maharashtra (final, 2026)"],
  ["karnataka", "Karnataka (draft; the old state rules continue)"],
  ["tamil_nadu", "Tamil Nadu (the 1973 rules continue)"],
  ["telangana", "Telangana (draft; the old state rules continue)"],
  ["other_state", "Another state"],
];
const CYCLE_FIELDS = ["templateBasicPercent", "templateHraPercent", "templateHraMetroPercent", "gratuityPercent", "maternityMedicalBonus"] as const;

function Provisional({ children }: { children: ReactNode }) {
  return <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">{children}</span>;
}

function SettingsForm({ api, today }: { api: ApiClient; today?: string }) {
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  // Z-52b (KL-121): a change may be dated ahead.
  const areaSetting = area.kind === "ok" ? area.data.data.find((a) => a.area === "payroll") : undefined;
  const dated = useDated(areaSetting, today, !areaSetting?.lock);
  const [fromError, setFromError] = useState<string | undefined>(undefined);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<CycleField, string>>>({});
  const [gErrors, setGErrors] = useState<{ reason?: string; interest?: string }>({});

  // Each load that arrives seeds the form; compared while rendering, not in an effect.
  const [seeded, setSeeded] = useState<typeof state | null>(null);
  if (seeded !== state) {
    setSeeded(state);
    if (state.kind === "ok") {
      const { updatedAt: _u, gratuityPeakHeadcount: _p, ...rest } = state.data;
      void _u;
      void _p;
      setForm(rest);
    }
  }

  if (state.kind === "loading" || (state.kind === "ok" && !form)) return <LoadingRows rows={3} label="Loading payroll settings" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const f = form!;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...f, [k]: v });
  // The payroll area of Admin › Policy settings (IMP-152): its source, and an org admin's lock.
  const setting = area.kind === "ok" ? area.data.data.find((a) => a.area === "payroll") : undefined;
  const locked = !!setting?.lock;

  async function save() {
    setProblem(null);
    const e = cycleErrors(f);
    setErrors(e);
    const g: typeof gErrors = {};
    const reason = (f.gratuityCoverageReason ?? "").trim();
    if (!f.gratuityCovered && (reason.length < 3 || reason.length > 500)) g.reason = "Give the reason in 3 to 500 characters.";
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(f.gratuityInterestPercent) || Number(f.gratuityInterestPercent) > 30) g.interest = "Enter a rate from 0 to 30, with up to two decimals.";
    setGErrors(g);
    const fe = dated.error();
    setFromError(fe);
    if (Object.keys(e).length || Object.keys(g).length || fe) return setProblem("Check the values marked below.");
    setBusy(true);
    const r = await saveSettings(api, { ...f, gratuityCoverageReason: f.gratuityCovered ? null : (f.gratuityCoverageReason ?? "").trim() }, dated.from);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    const datedWords = dated.refusal(r);
    if (datedWords) return setProblem(datedWords);
    if (r.kind === "ok") {
      const later = dated.savedWords("Payroll settings");
      dated.reset();
      if (later) reload();
      return void toasts.success({
        title: "Settings saved",
        description: later ?? "Settings saved. They apply from the next computed run; a month already approved keeps the values it used.",
      });
    }
    if (r.kind === "invalid") {
      const fe: Partial<Record<CycleField, string>> = {};
      for (const [k, code] of Object.entries(r.fields)) {
        if ((CYCLE_FIELDS as readonly string[]).includes(k)) fe[k as CycleField] = SETUP_WORDS[code] ?? "Check this value.";
      }
      setErrors(fe);
      if (r.fields.gratuityCoverageReason) {
        setGErrors({ reason: "Give the reason in 3 to 500 characters." });
        return setProblem("Check the values marked below.");
      }
      if (r.fields.payDay) return setProblem("Choose a pay day from 1 to 31.");
      if (r.fields.inputCutoffDay) return setProblem("Choose a cutoff day from 1 to 31.");
      if (Object.keys(fe).length) return setProblem("Check the values marked below.");
    }
    setProblem(failMessage(r));
  }

  const pct = (k: CycleField, label: string, hint?: string) => (
    <TextField
      label={label}
      inputMode="decimal"
      value={f[k]}
      error={errors[k]}
      hint={hint}
      disabled={locked || busy}
      onChange={(e) => set(k, e.target.value)}
    />
  );

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && !locked) void save();
      }}
      className="grid gap-5"
    >
      {state.data.updatedAt === null && (
        <p className="rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-3 py-2 text-[13px] text-ac-fg">
          These are provisional defaults; nothing is saved yet. Statutory values stay provisional until your payroll adviser confirms them.
        </p>
      )}
      {setting && <p className="text-[12px] text-ac-muted">Source: {plainSource(setting.source)}.</p>}
      {locked && setting?.lock && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy settings.
        </p>
      )}
      <fieldset disabled={locked} className="m-0 grid min-w-0 gap-5 border-0 p-0">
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
          <Radios
            legend="Pay date"
            name="payDateRule"
            value={f.payDateRule}
            onChange={(v) => set("payDateRule", v)}
            options={[
              ["last_working_day", "Last working day of the month"],
              ["fixed_day", "A fixed day"],
            ]}
          />
          <p className="-mt-2 text-[12px] text-ac-muted">
            {payDateWords(f.payDateRule, f.payDay)} A run opened without a pay date takes this one.
          </p>
          {f.payDateRule === "fixed_day" && (
            <SelectField
              label="Pay day"
              className="max-w-[240px]"
              value={String(f.payDay)}
              onChange={(e) => set("payDay", Number(e.target.value))}
              hint="In a shorter month, the month's last day. A weekly off or holiday moves it to the working day before."
              options={Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1}` }))}
            />
          )}
          <SelectField
            label="Inputs cutoff"
            className="max-w-[240px]"
            value={String(f.inputCutoffDay)}
            onChange={(e) => set("inputCutoffDay", Number(e.target.value))}
            hint={cutoffWords(f.inputCutoffDay)}
            options={Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1}` }))}
          />
          <p className="text-[13px] text-ac-fg">
            <span className="font-medium">Rounding:</span> each salary component to the nearest rupee, half up.
          </p>
        </Section>
        <Section
          title="Salary structure template"
          description="Used when a salary structure is built from the template under Salary. Changing it builds new structures only; existing structures and salaries keep their lines."
        >
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-ac-fg">
            {templateLine(f)} <Provisional>Provisional</Provisional>
          </p>
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            {pct("templateBasicPercent", "Basic (% of monthly gross)")}
            {pct("templateHraPercent", "HRA (% of Basic)")}
            {pct("templateHraMetroPercent", "HRA in a metro (% of Basic)")}
          </div>
          <Check
            label="Our city counts as a metro for HRA"
            checked={f.hraMetro}
            onChange={(v) => set("hraMetro", v)}
            hint="Bengaluru is among the 50% cities of rule 279 of the Income-tax Rules 2026. Verify with the CA under the new tax rules."
          />
          <Check
            label="CTC includes the employer's PF and gratuity"
            checked={f.ctcIncludesEmployerCosts}
            onChange={(v) => set("ctcIncludesEmployerCosts", v)}
            hint="Structures built from the template while this is on set the employer's PF (when PF is deducted) and the gratuity provision aside from a salary's CTC; the gross is the rest. A structure keeps the basis it was built with."
          />
          <Check
            label="CTC also includes the employer's ESI"
            checked={f.ctcIncludesEmployerEsi}
            onChange={(v) => set("ctcIncludesEmployerEsi", v)}
            hint="On structures whose CTC includes employer costs. When on, ESI is deducted and the gross is within the ESI ceiling, 3.25% of gross is set aside from the CTC too; when off, ESI is never set aside. Provisional default; confirm with the CA."
          />
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            {pct("gratuityPercent", "Gratuity provision (% of Basic)", "4.81% is 15/26 of a month's Basic for each year of service, over 12 months. Provisional; the CA confirms it.")}
          </div>
          {/* Z-29a (KL-141): the run pays the leave policy's bonus; maternityMedicalBonus is kept in the body unchanged. */}
          <p className="text-[12px] text-ac-muted">
            The maternity medical bonus is set in Leave › Policy, with whether the company provides free pre-natal and post-natal care. The payroll run of the month a birth&apos;s maternity leave starts pays it once.
          </p>
        </Section>
        <Section title="Statutory deductions" description="Turn on what the company is registered for. Rates, ceilings and slabs come from the versioned statutory rules.">
          <Check label="Deduct provident fund (EPF)" checked={f.pfEnabled} onChange={(v) => set("pfEnabled", v)} hint="Employee 12% and employer share on PF wages, up to the wage ceiling." />
          <Check label="Deduct Employees' State Insurance (ESI)" checked={f.esiEnabled} onChange={(v) => set("esiEnabled", v)} hint="For employees whose monthly salary is within the ESI limit." />
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <SelectField label="Professional tax" value={f.ptCode ?? ""} onChange={(e) => set("ptCode", (e.target.value || null) as Form["ptCode"])} options={PT.map(([value, label]) => ({ value, label }))} hint={PT_SCOPE[f.ptCode ?? ""]} />
            <SelectField label="Labour Welfare Fund" value={f.lwfState ?? ""} onChange={(e) => set("lwfState", (e.target.value || null) as Form["lwfState"])} options={LWF.map(([value, label]) => ({ value, label }))} />
          </div>
        </Section>
        <Section
          title="Gratuity"
          description="Chapter V of the Code on Social Security: who is covered, whose rules apply, and how a settlement works gratuity out. Provisional: the payroll adviser confirms these values."
        >
          {state.data.gratuityPeakHeadcount !== null && (
            <p className="text-[13px] text-ac-fg">
              {state.data.gratuityPeakHeadcount === 1 ? "1 person was" : `${state.data.gratuityPeakHeadcount} people were`} employed on one day in the last 12 months.
              Chapter V applies at ten.
            </p>
          )}
          <Check
            label="Chapter V (gratuity) covers the company"
            checked={f.gratuityCovered}
            onChange={(v) => set("gratuityCovered", v)}
            hint="Every factory, mine, plantation and port, and any shop or establishment with ten or more employees on any day of the last 12 months. Coverage is never switched off automatically when headcount falls (s.1(8)); switching it off is recorded with your reason. While off, settlements show gratuity as a note and do not pay it."
          />
          {!f.gratuityCovered && (
            <TextField
              label="Why is the company not covered?"
              value={f.gratuityCoverageReason ?? ""}
              maxLength={500}
              error={gErrors.reason}
              disabled={locked || busy}
              onChange={(e) => set("gratuityCoverageReason", e.target.value)}
            />
          )}
          <SelectField
            label="Gratuity rules"
            value={f.gratuityRules}
            onChange={(e) => set("gratuityRules", e.target.value as Form["gratuityRules"])}
            hint="Names the rules and forms; the amount is worked out by the Code's formula under all of them."
            options={GRATUITY_RULES.map(([value, label]) => ({ value, label }))}
          />
          <Check
            label="Days worked can complete the fifth year at settlement"
            checked={f.gratuityFifthYearRule}
            onChange={(v) => set("gratuityFifthYearRule", v)}
            hint="240 days worked (190 below a six-day week) in the 12 months before exit count as the fifth year: the view of the Madras, Kerala and Delhi High Courts; no Supreme Court ruling was found."
          />
          <TextField
            label="Interest on late gratuity (% a year)"
            className="max-w-[240px]"
            inputMode="decimal"
            value={f.gratuityInterestPercent}
            error={gErrors.interest}
            hint="Simple interest from the due date, 30 days after the last working day (s.56(4)). 10% is the rate courts apply."
            disabled={locked || busy}
            onChange={(e) => set("gratuityInterestPercent", e.target.value)}
          />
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
      </fieldset>
      {problem && <ErrorState message={problem} />}
      {!locked && dated.control({ disabled: busy, error: fromError })}
      {!locked && (
        <div className="flex justify-end">
          <button type="submit" className={primaryClass} disabled={busy}>
            <Busy busy={busy} label="Saving the settings" icon={Save}>
              Save settings
            </Busy>
          </button>
        </div>
      )}
    </form>
  );
}
const WAGE_WORDS: Record<SalaryComponent["wageClass"], string> = { wages: "Counts", excluded: "Excluded", none: "—" };

const KIND_SEGMENTS = [
  ["all", "All"],
  ["earning", "Earnings"],
  ["deduction", "Deductions"],
] as const;

function Components({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => components(api), [api]);
  const [editing, setEditing] = useState<SalaryComponent | "new" | null>(null);
  // UX-D-029 (PayrollSettings.dc.html components table): search and the kind segment. Components
  // are earnings or deductions only, so the design's Benefits, Perquisites and Reimbursements
  // segments have nothing to hold (claims are their own types, Payroll › Settings › Reimbursements).
  const [kind, setKind] = useState<(typeof KIND_SEGMENTS)[number][0]>("all");
  const [q, setQ] = useState("");
  const all = state.kind === "ok" ? state.data : [];
  const count = (k: (typeof KIND_SEGMENTS)[number][0]) => (k === "all" ? all.length : all.filter((c) => c.kind === k).length);
  const needle = q.trim().toLowerCase();
  const shown = all.filter((c) => (kind === "all" || c.kind === kind) && (!needle || c.code.toLowerCase().includes(needle) || c.name.toLowerCase().includes(needle)));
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
          <div className="flex flex-wrap items-center gap-2.5 px-3 py-2.5">
            <span className="relative max-[720px]:w-full">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ac-muted" />
              <input
                type="search"
                aria-label="Search components"
                placeholder="Search code or name"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className={cn(inputClass, "h-8 w-[250px] max-w-full pl-8 text-[13px] max-[720px]:w-full")}
              />
            </span>
            <RadioGroup aria-label="Kind" className="ml-auto flex flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5 max-[720px]:ml-0">
              {KIND_SEGMENTS.map(([k, words]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  aria-label={`${words} ${count(k)}`}
                  onClick={() => setKind(k)}
                  className={cn(
                    "inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    kind === k && "bg-ac-card font-semibold text-ac-fg shadow-xs",
                  )}
                >
                  {words}
                  <span className="text-[11px] text-ac-muted tabular-nums">{count(k)}</span>
                </button>
              ))}
            </RadioGroup>
          </div>
          {shown.length === 0 && (
            <p className="border-t border-ac-border px-4 py-6 text-center text-[13px] text-ac-muted">No component matches. Try another search or kind.</p>
          )}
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
                {shown.map((c) => (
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

const RUPEES = /^\d{1,10}(\.\d{1,2})?$/;
const gradeName = (b: GradeBand) => `${b.grade.code} ${b.grade.name}`;

/** Each grade's annual CTC band (Z-41b, KL-118; provisional, the company's own figures): a salary
 * outside it is a warning on the revision, never a refusal. Covered by the payroll lock. */
export function GradeBands({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => gradeBands(api), [api]);
  const [editing, setEditing] = useState<GradeBand | null>(null);
  const [clearing, setClearing] = useState<string | null>(null);
  const locked = state.kind === "ok" && state.data.locked;

  // UX-F-047: a refused clear is an error toast, so the table does not move under the pointer.
  async function clear(b: GradeBand) {
    setClearing(b.grade.id);
    const r = await clearGradeBand(api, b.grade.id);
    setClearing(null);
    if (r.kind === "ok") {
      toasts.success({ title: "Band cleared", description: `Band cleared for ${gradeName(b)}.` });
      return reload();
    }
    if (r.kind === "signed_out") return goToSignIn();
    toasts.error({ title: "Couldn't clear the band", description: failMessage(r) });
  }

  return (
    <Section
      title="CTC bands by grade"
      description="The annual CTC range each grade pays, the company's own figures. A salary revision outside the person's grade band shows a warning and can still be saved. Only payroll settings managers see bands."
    >
      {locked && (
        <p className="flex items-center gap-2 text-[13px] text-ac-muted">
          <Lock aria-hidden="true" className="size-4" />
          An org admin has locked the payroll settings, so bands do not change until they unlock them.
        </p>
      )}
      {state.kind === "loading" ? (
        <LoadingRows label="Loading CTC bands" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <p className="text-[13px] text-ac-muted">No grades yet. Add grades under Settings, Organisation, Structure.</p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-ac-border">
          <ScrollRegion label="CTC bands table">
            <table aria-label="CTC bands by grade" className="w-full min-w-[560px] border-collapse text-[13px]">
              <thead className="border-b border-ac-border bg-ac-surface-2">
                <tr>
                  <th scope="col" className={thClass}>Grade</th>
                  <th scope="col" className={thClass}>Level</th>
                  <th scope="col" className={thClass}>Annual CTC band</th>
                  {!locked && (
                    <th scope="col" className={thClass}>
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {state.data.data.map((b) => (
                  <tr key={b.grade.id} className="border-b border-ac-border last:border-0">
                    <td className={tdClass}>
                      <span className="font-mono text-[12.5px]">{b.grade.code}</span> <span className="font-semibold text-ac-fg">{b.grade.name}</span>
                      {b.grade.status === "inactive" && <span className="text-ac-muted"> (inactive)</span>}
                    </td>
                    <td className={tdClass}>{b.grade.level}</td>
                    <td className={cn(tdClass, "tabular-nums")}>{b.ctcMin && b.ctcMax ? bandWords(b.ctcMin, b.ctcMax) : <span className="text-ac-muted">No band</span>}</td>
                    {!locked && (
                      <td className={cn(tdClass, "whitespace-nowrap text-right")}>
                        <button type="button" className={buttonClass} aria-label={`Set band of ${gradeName(b)}`} onClick={() => setEditing(b)}>
                          Set band
                        </button>
                        {b.ctcMin && (
                          <button type="button" className={cn(buttonClass, "ml-2")} aria-label={`Clear the band of ${gradeName(b)}`} disabled={clearing !== null} onClick={() => void clear(b)}>
                            <Busy busy={clearing === b.grade.id} label="Clearing the band">
                              Clear
                            </Busy>
                          </button>
                        )}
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
        <BandDialog
          api={api}
          band={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toasts.success({ title: "Band saved", description: `Band saved for ${gradeName(editing)}.` });
            setEditing(null);
            reload();
          }}
        />
      )}
    </Section>
  );
}

function BandDialog({ api, band, onClose, onSaved }: { api: ApiClient; band: GradeBand; onClose: () => void; onSaved: () => void }) {
  const [min, setMin] = useState(band.ctcMin ?? "");
  const [max, setMax] = useState(band.ctcMax ?? "");
  const [errors, setErrors] = useState<{ min?: string; max?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: typeof errors = {};
    if (!RUPEES.test(min.trim()) || Number(min) <= 0) e.min = "Enter the lowest annual CTC in rupees, above zero.";
    if (!RUPEES.test(max.trim())) e.max = "Enter the highest annual CTC in rupees.";
    else if (!e.min && Number(max) < Number(min)) e.max = "The highest CTC is at least the lowest.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const r = await setGradeBand(api, band.grade.id, { ctcMin: Number(min).toFixed(2), ctcMax: Number(max).toFixed(2) });
    setBusy(false);
    if (r.kind === "ok") return onSaved();
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      if (r.fields.ctcMin) return setErrors({ min: "Enter the lowest annual CTC in rupees, above zero." });
      if (r.fields.ctcMax) return setErrors({ max: "The highest CTC is at least the lowest." });
    }
    if (r.kind === "conflict" && r.code === "setting_locked") return setProblem("An org admin has locked the payroll settings. Ask them to unlock it.");
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`CTC band of ${gradeName(band)}`}
      description="The annual CTC this grade pays, from the lowest to the highest. A change is recorded as a new version of the payroll settings."
      submitLabel="Save band"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Lowest annual CTC (₹)" inputMode="decimal" value={min} error={errors.min} onChange={(e) => setMin(e.target.value)} />
      <TextField label="Highest annual CTC (₹)" inputMode="decimal" value={max} error={errors.max} onChange={(e) => setMax(e.target.value)} />
    </FormDialog>
  );
}
