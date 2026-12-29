// The statutory rules' families, fields and words (Z-20; owner decision D-10). Pure functions, no API
// calls. Every value arrives as the API sends it (rupees and percentages as decimal strings) and is
// only checked for its form here; the API checks each rule again for its family and keeps it.
import { money } from "./payroll-logic";

export type RuleSource = { ref: string; tag: "P" | "S" | "K" | "C"; alternative?: string | null };
export type RuleVersion = {
  effectiveFrom: string;
  rule: Record<string, unknown>;
  source: RuleSource;
  origin: "default" | "company";
  ruleSha: string;
  confirmation: { confirmedBy: string; confirmedAt: string } | null;
};

type Num = { key: string; label: string; hint?: string };
export type Field =
  | (Num & { kind: "rupees" | "percent"; optional?: boolean; none?: string })
  | (Num & { kind: "int"; min: number; max: number; optional?: boolean; none?: string })
  | (Num & { kind: "bool" })
  | (Num & { kind: "choice"; options: [string, string][] })
  | (Num & { kind: "bands"; amount: "rupees" | "percent"; february?: boolean; optional?: boolean; zeroFirst?: boolean })
  | (Num & { kind: "months" })
  | (Num & { kind: "classes" })
  | (Num & { kind: "group"; fields: Field[] })
  | (Num & { kind: "pattern" })
  // UX-D-038 (filing_due): four MM-DD dates, one a quarter; and days per state code, a map.
  | (Num & { kind: "monthDays"; labels: string[] })
  | (Num & { kind: "stateDays"; none: string });

export type Kind =
  | "pf"
  | "esi"
  | "pt"
  | "lwf"
  | "gratuity"
  | "bonus"
  | "tax"
  | "no_pan"
  | "loan_perquisite"
  | "settlement"
  | "exit_compensation"
  | "id_formats"
  | "filing_due";
type Spec = { title: string; description: string; fields: Field[] };

const regime = (label: string, key: string): Field => ({
  key,
  label,
  kind: "group",
  fields: [
    { key: "standardDeduction", label: "Standard deduction", kind: "rupees" },
    { key: "slabs", label: "Slabs", kind: "bands", amount: "percent", zeroFirst: true },
    { key: "seniorSlabs", label: "Slabs from 60 to 79", kind: "bands", amount: "percent", optional: true, zeroFirst: true },
    { key: "superSeniorSlabs", label: "Slabs from 80", kind: "bands", amount: "percent", optional: true, zeroFirst: true },
    { key: "rebateLimit", label: "Rebate up to income of", kind: "rupees" },
    { key: "rebateMax", label: "Most rebate", kind: "rupees" },
    { key: "rebateMarginal", label: "Marginal relief on the rebate", kind: "bool" },
    { key: "surchargeCapPercent", label: "Surcharge cap", kind: "percent", hint: "0.00 for none" },
    { key: "allowsDeductions", label: "Deductions, HRA and home-loan interest allowed", kind: "bool" },
    { key: "allowsProfessionalTax", label: "Professional tax deducted from salary", kind: "bool" },
  ],
});

const pattern = (key: string, label: string): Field => ({ key, label, kind: "pattern", hint: "A whole-value pattern, from ^ to $" });

export const SPECS: Record<Kind, Spec> = {
  // UX-D-038 (owner decision D-80 (10); Z-28e): when each filing falls due, for the filing tracker and
  // the compliance calendar. Provisional, with its source, until the payroll adviser confirms it.
  filing_due: {
    title: "Statutory due dates",
    description:
      "When each filing falls due, for the filing tracker and the compliance calendar. Provisional until the payroll adviser confirms them. Professional tax dates are set per state and start empty.",
    fields: [
      { key: "pfDays", label: "PF: days after the wage month", kind: "int", min: 0, max: 60 },
      { key: "esiDays", label: "ESI: days after the wage month", kind: "int", min: 0, max: 60 },
      { key: "tdsDepositDay", label: "TDS deposit: day of the next month", kind: "int", min: 1, max: 28 },
      { key: "tdsMarchDepositDay", label: "March's TDS deposit: day of April", kind: "int", min: 1, max: 30 },
      {
        key: "statementDue",
        label: "TDS statement (Form 138) due",
        kind: "monthDays",
        labels: ["April to June", "July to September", "October to December", "January to March"],
        hint: "Each quarter's date as MM-DD; the last two fall in the next calendar year.",
      },
      { key: "lwfDays", label: "Labour welfare fund: days after the month deducted", kind: "stateDays", none: "None set: no due date" },
      {
        key: "ptDays",
        label: "Professional tax: days after the statement's period",
        kind: "stateDays",
        none: "None set: Karnataka keeps its s.6A rule; other states have no due date",
      },
    ],
  },
  // Z-28a2 (owner decision D-28 (3)): the registration number formats, for the adviser to confirm.
  id_formats: {
    title: "Registration number formats",
    description:
      "The shapes the company's EPF, ESI, professional tax, labour welfare fund and shops and establishments numbers must have. Provisional, from public examples, until the adviser confirms them.",
    fields: [
      pattern("epf", "EPF establishment code"),
      pattern("esi", "ESI employer code"),
      pattern("pt", "Professional tax registration"),
      pattern("lwf", "Labour welfare fund registration"),
      pattern("shops", "Shops and establishments registration"),
    ],
  },
  pf: {
    title: "Employees' Provident Fund (EPF)",
    description: "Contributions on the PF wage, the pension (EPS) and insurance (EDLI) shares and the admin charge.",
    fields: [
      { key: "ceiling", label: "Wage ceiling", kind: "rupees", hint: "The ceiling setting under Statutory outputs applies over it from its own date." },
      { key: "employeePercent", label: "Employee contribution", kind: "percent" },
      { key: "employerPercent", label: "Employer contribution", kind: "percent", hint: "The whole share, pension included." },
      { key: "epsPercent", label: "Pension (EPS) share", kind: "percent" },
      { key: "edliPercent", label: "Insurance (EDLI)", kind: "percent" },
      { key: "adminPercent", label: "Admin charge", kind: "percent" },
      { key: "adminMinimum", label: "Smallest admin charge", kind: "rupees" },
      { key: "govtEpsCeiling", label: "Government EPS wage limit", kind: "rupees", hint: "For reconciliation only; never charged." },
      { key: "higherPensionExtraPercent", label: "Higher pension: further employer EPS above the government limit", kind: "percent", optional: true,
        none: "None set: not offered", hint: "For an EPS-1995 higher-pension member only. Left empty, EPS stays on the wage ceiling." },
      { key: "deferredPensionAge", label: "Deferred pension: EPS to the age of", kind: "int", min: 50, max: 70, optional: true,
        none: "None set: not offered", hint: "For a member who defers the pension. Left empty, EPS stops at the company's EPS age limit." },
    ],
  },
  esi: {
    title: "Employees' State Insurance (ESI)",
    description: "Contributions on gross pay, for employees under the wage ceiling.",
    fields: [
      { key: "ceiling", label: "Wage ceiling", kind: "rupees" },
      { key: "disabledCeiling", label: "Wage ceiling for a person with a disability", kind: "rupees" },
      { key: "lowDailyWage", label: "No employee share up to a daily wage of", kind: "rupees", optional: true, none: "None set: no exemption",
        hint: "The employer's share is still paid. Left empty, everyone covered pays their share." },
      { key: "employeePercent", label: "Employee contribution", kind: "percent" },
      { key: "employerPercent", label: "Employer contribution", kind: "percent" },
    ],
  },
  pt: {
    title: "Professional tax",
    description: "The state's monthly or half-yearly bands, its women's table and who is exempt.",
    fields: [
      { key: "halfYearly", label: "Levied on half-yearly income", kind: "bool" },
      { key: "bands", label: "Bands", kind: "bands", amount: "rupees", february: true },
      { key: "women", label: "Women's bands", kind: "bands", amount: "rupees", february: true, optional: true },
      { key: "exemptAge", label: "Exempt from age", kind: "int", min: 0, max: 120, hint: "0 when the law has no such rule." },
      { key: "exempt", label: "Exempt classes", kind: "classes" },
    ],
  },
  lwf: {
    title: "Labour welfare fund",
    description: "The state's contribution and the wage months it is deducted from.",
    fields: [
      { key: "months", label: "Deducted in", kind: "months" },
      { key: "employee", label: "Employee contribution", kind: "rupees" },
      { key: "employer", label: "Employer contribution", kind: "rupees" },
    ],
  },
  gratuity: {
    title: "Gratuity",
    description: "The formula, the service it needs, the most payable and the tax-free amount.",
    fields: [
      { key: "daysPerYear", label: "Days' wages a year of service", kind: "int", min: 1, max: 366 },
      { key: "divisor", label: "Divisor of the monthly wage", kind: "int", min: 1, max: 31 },
      { key: "minYears", label: "Least service, in years", kind: "int", min: 0, max: 50 },
      { key: "fixedTermMinYears", label: "Least service on a fixed term, in years", kind: "int", min: 0, max: 50 },
      { key: "ceiling", label: "Most payable", kind: "rupees" },
      { key: "taxFreeCap", label: "Tax-free up to", kind: "rupees" },
    ],
  },
  bonus: {
    title: "Statutory bonus",
    description: "Who is eligible, the wage it is calculated on and its least and most rate.",
    fields: [
      { key: "eligibleWageLimit", label: "Eligible up to wages of", kind: "rupees" },
      { key: "calculationFloor", label: "Calculated on at least", kind: "rupees" },
      { key: "minPercent", label: "Least rate", kind: "percent" },
      { key: "maxPercent", label: "Most rate", kind: "percent" },
    ],
  },
  tax: {
    title: "Income tax (TDS on salary)",
    description: "Both regimes' slabs and rebates, the surcharge, the cess and the deduction limits.",
    fields: [
      regime("New regime", "new"),
      regime("Old regime", "old"),
      { key: "surcharge", label: "Surcharge bands", kind: "bands", amount: "percent" },
      { key: "cessPercent", label: "Health and education cess", kind: "percent" },
      { key: "cap80c", label: "Section 80C limit", kind: "rupees" },
      { key: "capHomeLoan", label: "Home-loan interest limit", kind: "rupees" },
      { key: "cap80dSelf", label: "Section 80D limit", kind: "rupees" },
      { key: "cap80dSenior", label: "Section 80D limit for a senior citizen", kind: "rupees" },
      // Z-21 (s.127, s.128, s.133, s.124(3), s.153 of the 2025 Act): left empty, the deduction is not given.
      { key: "cap80dd", label: "Section 80DD limit", kind: "rupees", optional: true },
      { key: "cap80ddSevere", label: "Section 80DD limit, severe disability", kind: "rupees", optional: true },
      { key: "cap80ddb", label: "Section 80DDB limit", kind: "rupees", optional: true },
      { key: "cap80ddbSenior", label: "Section 80DDB limit for a senior patient", kind: "rupees", optional: true },
      { key: "cap80gPercent", label: "Section 80G: at most this share of income", kind: "percent", optional: true,
        hint: "Of the income after the other deductions." },
      { key: "capNps", label: "NPS 80CCD(1B) limit", kind: "rupees", optional: true },
      { key: "capSavingsInterest", label: "Savings interest limit (80TTA)", kind: "rupees", optional: true },
      { key: "capSeniorInterest", label: "Deposit interest limit from 60 (80TTB)", kind: "rupees", optional: true },
      { key: "landlordPanAbove", label: "Landlord's PAN asked above this yearly rent (Form 124)", kind: "rupees", optional: true,
        none: "None set: asked at any rent", hint: "Income-tax Rules 2026 rule 205. Left empty, the PAN is asked at any rent." },
    ],
  },
  no_pan: {
    title: "Tax without a PAN",
    description: "The rate when an employee has no valid PAN.",
    fields: [{ key: "percent", label: "Rate", kind: "percent" }],
  },
  // Z-25c (owner decision D-17 (7)): the benchmark rate is entered each tax year; until then none.
  loan_perquisite: {
    title: "Perquisite on loans",
    description:
      "The taxable value of an interest-free or cheap loan from the company: above the threshold, each loan's balance at the benchmark rate less the rate charged. Taxed in payroll, not paid.",
    fields: [
      { key: "threshold", label: "No perquisite while the loans in all are at most", kind: "rupees" },
      { key: "benchmarkPercent", label: "Benchmark rate (SBI's on 1 April)", kind: "percent", optional: true, none: "None set: no perquisite valued" },
      { key: "medicalExempt", label: "Medical-treatment loans exempt but on the insured part", kind: "bool" },
    ],
  },
  // Z-27a (owner decisions D-14 (2) and D-10): the settlement's legal due dates.
  settlement: {
    title: "Full and final settlement due dates",
    description:
      "When a leaver's final wages, gratuity and letters are due. Settlements show the dates, and payroll is warned the working day before the wages are due.",
    fields: [
      { key: "wageDueWorkingDays", label: "Wages paid within (working days)", kind: "int", min: 0, max: 30 },
      {
        key: "dueFrom",
        label: "Counted from",
        kind: "choice",
        options: [
          ["lwd", "The last working day"],
          ["acceptance", "The resignation's acceptance"],
        ],
      },
      { key: "gratuityDueDays", label: "Gratuity paid within (days)", kind: "int", min: 0, max: 365 },
      { key: "lettersDueDays", label: "Service certificate and relieving letter within (days)", kind: "int", min: 0, max: 365 },
    ],
  },
  // Z-27c (owner decisions D-14 and D-10): the settlement's statutory heads.
  exit_compensation: {
    title: "Retrenchment, Telangana compensation and bonus at exit",
    description:
      "Retrenchment compensation (IR Code s.70) and the re-skilling fund (s.83), Telangana's service compensation (S&E Act s.47) and when a leaver gets the statutory bonus (Code on Wages ss.26, 41).",
    fields: [
      { key: "retrenchmentDaysPerYear", label: "Retrenchment: days' average pay a year", kind: "int", min: 0, max: 60 },
      { key: "retrenchmentDivisor", label: "Retrenchment: a day's pay is the monthly pay ÷", kind: "int", min: 1, max: 31 },
      { key: "retrenchmentMinYears", label: "Retrenchment: minimum years of service", kind: "int", min: 0, max: 10 },
      { key: "partYearMonths", label: "A part of a year counts above (months)", kind: "int", min: 0, max: 11 },
      { key: "reskillingDays", label: "Re-skilling fund: days' wages", kind: "int", min: 0, max: 60 },
      { key: "retrenchmentTaxFree", label: "Retrenchment compensation tax-free up to", kind: "rupees" },
      { key: "telanganaDaysPerYear", label: "Telangana: days' average wages a year", kind: "int", min: 0, max: 60 },
      { key: "telanganaMinYears", label: "Telangana: minimum years of service", kind: "int", min: 0, max: 10 },
      { key: "telanganaWithGratuity", label: "Telangana compensation paid with gratuity", kind: "bool" },
      { key: "bonusMinEmployees", label: "Statutory bonus: persons employed at least", kind: "int", min: 0, max: 10000 },
      { key: "bonusMinDays", label: "Statutory bonus: days worked in the year at least", kind: "int", min: 0, max: 366 },
    ],
  },
};

const STATES: Record<string, string> = {
  MH: "Maharashtra",
  KA: "Karnataka",
  TS: "Telangana",
  TN: "Tamil Nadu",
  "TN-CHENNAI": "Tamil Nadu (Chennai)",
  GJ: "Gujarat",
  WB: "West Bengal",
};

export const CLASS_WORDS: Record<string, string> = {
  armed_forces: "Members of the armed forces",
  disability: "A person with a benchmark disability",
  disability_guardian: "Parent or guardian of a child with a disability",
};

export const MONTH_WORDS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const familyKind = (family: string): Kind => family.split(":")[0] as Kind;
export const familyState = (family: string): string | null => {
  const code = family.split(":")[1];
  return code ? (STATES[code] ?? code) : null;
};
export function familyTitle(family: string): string {
  const state = familyState(family);
  const title = SPECS[familyKind(family)]?.title ?? family;
  return state ? `${title}, ${state}` : title;
}

const TAGS: Record<RuleSource["tag"], string> = {
  P: "Primary source read",
  S: "Secondary sources only",
  K: "Statute as known, not re-read",
  C: "Sources conflict",
};
export const tagWords = (tag: RuleSource["tag"]): string => TAGS[tag];

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-20" or a timestamp → "20 Dec 2026", the day as written (UTC for a timestamp). */
export function dayText(value: string): string {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return `${d} ${SHORT_MONTHS[m! - 1]} ${y}`;
}

export function statusLine(v: Pick<RuleVersion, "confirmation">): string {
  return v.confirmation
    ? `Confirmed by ${v.confirmation.confirmedBy} on ${dayText(v.confirmation.confirmedAt)}`
    : "Owner-approved; awaiting adviser confirmation";
}

/** The latest version starting on or before the day; undefined when none has started. */
export function versionInForce(list: RuleVersion[], day: string): RuleVersion | undefined {
  let out: RuleVersion | undefined;
  for (const v of list) if (v.effectiveFrom <= day && (!out || v.effectiveFrom > out.effectiveFrom)) out = v;
  return out;
}

export const isLocked = (list: RuleVersion[]): boolean => list.some((v) => v.confirmation !== null);

type Band = { above?: string; tax?: string; percent?: string; february?: string };

function bandsText(bands: Band[], amount: "rupees" | "percent"): string {
  return bands
    .map((b, i) => {
      const value = amount === "percent" ? `${b.percent}%` : money(String(b.tax));
      const feb = b.february ? ` (February ${money(b.february)})` : "";
      return `${i === 0 ? "Above" : "above"} ${money(String(b.above))}: ${value}${feb}`;
    })
    .join("; ");
}

function valueText(f: Field, v: unknown, kind: Kind): string {
  if ((f.kind === "rupees" || f.kind === "percent" || f.kind === "int") && f.optional && v === undefined) return f.none ?? "None set: no deduction";
  switch (f.kind) {
    case "rupees":
      return `${money(String(v))}${f.key === "ceiling" && (kind === "pf" || kind === "esi") ? " a month" : ""}`;
    case "percent":
      return `${String(v)}%`;
    case "int":
      return String(v);
    case "bool":
      return v ? "Yes" : "No";
    case "choice":
      return f.options.find(([value]) => value === v)?.[1] ?? String(v);
    case "bands":
      return Array.isArray(v) && v.length ? bandsText(v as Band[], f.amount) : "None";
    case "months":
      return (v as number[]).map((m) => MONTH_WORDS[m - 1]).join(", ");
    case "classes":
      return (v as string[]).length ? (v as string[]).map((c) => CLASS_WORDS[c] ?? c).join("; ") : "None";
    case "group":
      return "";
    case "pattern":
      return String(v ?? "");
    case "monthDays":
      return ((v ?? []) as string[]).map((d, i) => `${f.labels[i]}: ${monthDayText(d)}`).join("; ");
    case "stateDays": {
      const rows = stateRows(v);
      return rows.length ? rows.map(([code, days]) => `${STATES[code] ?? code}: ${days} ${days === 1 ? "day" : "days"}`).join("; ") : f.none;
    }
  }
}

const monthDayText = (d: string) => `${Number(d.slice(3, 5))} ${SHORT_MONTHS[Number(d.slice(0, 2)) - 1] ?? d}`;

/** A state-days value as [code, days] rows: a map from the API, or the editor's rows. */
export function stateRows(v: unknown): [string, unknown][] {
  if (Array.isArray(v)) return (v as { code: string; days: unknown }[]).map((r) => [r.code, r.days]);
  return Object.entries((v ?? {}) as Record<string, unknown>);
}

/** The rule as the API takes it: each state-days field's editor rows back to a map. */
export function ruleBody(family: string, rule: Record<string, unknown>): Record<string, unknown> {
  const out = { ...rule };
  for (const f of SPECS[familyKind(family)].fields) {
    if (f.kind !== "stateDays" || !Array.isArray(out[f.key])) continue;
    const rows = stateRows(out[f.key]);
    if (rows.length === 0 && f.key === "ptDays") delete out[f.key];
    else out[f.key] = Object.fromEntries(rows);
  }
  return out;
}

/** The rule's values as [label, words] rows; a group's rows carry its label first. */
export function ruleRows(family: string, rule: Record<string, unknown>): [string, string][] {
  const kind = familyKind(family);
  const rows: [string, string][] = [];
  const walk = (fields: Field[], obj: Record<string, unknown>, prefix: string) => {
    for (const f of fields) {
      if (f.kind === "group") {
        walk(f.fields, (obj[f.key] ?? {}) as Record<string, unknown>, `${prefix}${f.label}: `);
        continue;
      }
      if (f.kind === "bands" && f.optional && obj[f.key] === undefined) continue;
      rows.push([`${prefix}${f.label}`, valueText(f, obj[f.key], kind)]);
    }
  };
  walk(SPECS[kind].fields, rule, "");
  return rows;
}

const RUPEES = /^\d{1,10}(\.\d{1,2})?$/;

/** A whole-value pattern of 3 to 200 characters that compiles (Z-28a2). */
function wholePattern(v: unknown): boolean {
  if (typeof v !== "string" || v.length < 3 || v.length > 200 || !v.startsWith("^") || !v.endsWith("$")) return false;
  try {
    new RegExp(v);
    return true;
  } catch {
    return false;
  }
}
const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;

/** "07-31": a real day of a month (29 February allowed), as MM-DD. */
function realMonthDay(v: unknown): boolean {
  if (typeof v !== "string" || !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v)) return false;
  const [m, d] = v.split("-").map(Number) as [number, number];
  return d <= new Date(Date.UTC(2028, m, 0)).getUTCDate();
}
const asNumber = (s: string) => Number(s);

/** Problems with a rule's form, keyed by the field's path ("bands.1.above"); empty when none. */
export function validateRule(family: string, rule: Record<string, unknown>): Record<string, string> {
  const errors: Record<string, string> = {};
  const rupees = (path: string, v: unknown) => {
    if (typeof v !== "string" || !RUPEES.test(v)) errors[path] = "Enter rupees, like 21000.00.";
  };
  const percent = (path: string, v: unknown) => {
    if (typeof v !== "string" || !PERCENT.test(v) || asNumber(v) > 100) errors[path] = "Enter a percentage from 0 to 100, like 0.75.";
  };
  const walk = (fields: Field[], obj: Record<string, unknown>, prefix: string) => {
    for (const f of fields) {
      const path = `${prefix}${f.key}`;
      const v = obj[f.key];
      switch (f.kind) {
        case "rupees":
          if (!(v === undefined && f.optional)) rupees(path, v);
          break;
        case "percent":
          if (!(v === undefined && f.optional)) percent(path, v);
          break;
        case "int":
          if (v === undefined && f.optional) break;
          if (typeof v !== "number" || !Number.isInteger(v) || v < f.min || v > f.max)
            errors[path] = `Enter a whole number from ${f.min} to ${f.max}.`;
          break;
        case "bands": {
          if (v === undefined && f.optional) break;
          const bands = (v ?? []) as Band[];
          if (!bands.length && f.key !== "surcharge") {
            errors[path] = "Add at least one band.";
            break;
          }
          bands.forEach((b, i) => {
            rupees(`${path}.${i}.above`, b.above);
            if (f.amount === "percent") percent(`${path}.${i}.percent`, b.percent);
            else rupees(`${path}.${i}.tax`, b.tax);
            if (b.february !== undefined) rupees(`${path}.${i}.february`, b.february);
            if (i === 0 && f.zeroFirst && b.above !== undefined && asNumber(b.above) !== 0 && !errors[`${path}.0.above`])
              errors[`${path}.0.above`] = "The first slab starts at 0.";
            const prev = bands[i - 1];
            if (prev && !errors[`${path}.${i}.above`] && asNumber(String(b.above)) <= asNumber(String(prev.above)))
              errors[`${path}.${i}.above`] = "Each band starts above the one before.";
          });
          break;
        }
        case "months":
          if (!Array.isArray(v) || v.length === 0) errors[path] = "Choose at least one month.";
          break;
        case "choice":
          if (!f.options.some(([value]) => value === v)) errors[path] = "Choose one.";
          break;
        case "group":
          walk(f.fields, (v ?? {}) as Record<string, unknown>, `${path}.`);
          break;
        case "pattern":
          if (!wholePattern(v)) errors[path] = "Enter a pattern that starts with ^ and ends with $, like ^[0-9]{17}$.";
          break;
        case "monthDays":
          f.labels.forEach((_, i) => {
            const d = ((v ?? []) as unknown[])[i];
            if (!realMonthDay(d)) errors[`${path}.${i}`] = "Enter a real day as MM-DD, like 07-31.";
          });
          break;
        case "stateDays": {
          const seen = new Set<string>();
          stateRows(v).forEach(([code, days], i) => {
            if (!/^[A-Z][A-Z-]{1,19}$/.test(code)) errors[`${path}.${i}.code`] = "Enter the state's code in capitals, like MH.";
            else if (seen.has(code)) errors[`${path}.${i}.code`] = "This state is already listed.";
            seen.add(code);
            if (typeof days !== "number" || !Number.isInteger(days) || days < 0 || days > 60) errors[`${path}.${i}.days`] = "Enter a whole number from 0 to 60.";
          });
          break;
        }
        default:
          break;
      }
    }
  };
  walk(SPECS[familyKind(family)].fields, rule, "");
  return errors;
}
