// Payroll setup (PAY-003, PAY-004, PAY-007; PayrollSettings.dc.html, Salary.dc.html; IMP-082),
// written before the screens: settings with provisional defaults, salary components,
// structures with a CTC preview, and each employee's salary with revisions.
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PayrollSettings } from "./settings";
import { SalaryStructures } from "./salary";
import { SETUP_WORDS } from "./payroll-client";

const defaults = {
  payDay: 1,
  payableDaysBasis: "calendar",
  pfEnabled: false,
  esiEnabled: false,
  ptCode: null,
  lwfState: null,
  defaultRegime: "new",
  updatedAt: null,
  payDateRule: "last_working_day",
  inputCutoffDay: 25,
  rounding: "nearest_rupee",
  templateBasicPercent: "50.00",
  templateHraPercent: "40.00",
  templateHraMetroPercent: "50.00",
  hraMetro: true,
  ctcIncludesEmployerCosts: true,
  gratuityPercent: "4.81",
  maternityMedicalBonus: "3500.00",
  gratuityCovered: true,
  gratuityCoverageReason: null,
  gratuityRules: "central",
  gratuityFifthYearRule: true,
  gratuityInterestPercent: "10.00",
  gratuityPeakHeadcount: 12,
};
const cycleDefaults = {
  payDateRule: "last_working_day",
  inputCutoffDay: 25,
  rounding: "nearest_rupee",
  templateBasicPercent: "50.00",
  templateHraPercent: "40.00",
  templateHraMetroPercent: "50.00",
  hraMetro: true,
  ctcIncludesEmployerCosts: true,
  gratuityPercent: "4.81",
  maternityMedicalBonus: "3500.00",
  gratuityCovered: true,
  gratuityCoverageReason: null,
  gratuityRules: "central",
  gratuityFifthYearRule: true,
  gratuityInterestPercent: "10.00",
};
const basic = { id: "c1", code: "BASIC", name: "Basic", kind: "earning", wageClass: "wages", taxable: true, active: true };
const hra = { id: "c2", code: "HRA", name: "House rent allowance", kind: "earning", wageClass: "excluded", taxable: true, active: true };
const special = { id: "c3", code: "SPECIAL", name: "Special allowance", kind: "earning", wageClass: "excluded", taxable: true, active: true };
const canteen = { id: "c4", code: "CANTEEN", name: "Canteen", kind: "deduction", wageClass: "none", taxable: false, active: false };

function settingsApi(over: (c: Call) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/payroll/settings") return [200, defaults];
    if (c.url === "/payroll/components") return [200, { data: [basic, hra, canteen] }];
    return [404];
  });
}

describe("PayrollSettings", () => {
  // D-77 (UX-D-028): the registrations payslips and filings print, read from the company's legal details.
  it("shows the company's statutory registrations read-only, with where to change them", async () => {
    const legal = {
      legalName: "Fictional Example Technologies Private Limited", registeredAddress: null, pan: "AAACF1234E", tan: "BLRF12345E", gstin: null,
      epfEstablishmentCode: "KNBNG0012345000", esiEmployerCode: "53000123450001001", ptRegistration: "PTEC/BLR/000123", lwfRegistration: null,
      shopsActRegistration: null, signatoryName: null, signatoryDesignation: null, canChange: false,
    };
    const { api } = settingsApi((c) => (c.url === "/organization/legal-details" ? [200, legal] : undefined));
    const { container, unmount } = render(<PayrollSettings api={api} canManage />);
    const card = await screen.findByRole("region", { name: "Statutory registrations" });
    const items = Object.fromEntries(within(card).getAllByRole("term").map((t) => [t.textContent, t.nextElementSibling?.textContent]));
    expect(items).toMatchObject({
      "EPF establishment code": "KNBNG0012345000",
      "ESI employer code": "53000123450001001",
      "Professional tax registration": "PTEC/BLR/000123",
      "Labour Welfare Fund registration": "Not set",
      PAN: "AAACF1234E",
      TAN: "BLRF12345E",
      GSTIN: "Not set",
    });
    expect(within(card).queryByRole("link", { name: /Change in organisation settings/ })).toBeNull();
    expect(within(card).getByText(/An organisation administrator changes them/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    unmount();
    const editable = settingsApi((c) => (c.url === "/organization/legal-details" ? [200, { ...legal, canChange: true }] : undefined));
    render(<PayrollSettings api={editable.api} canManage />);
    const link = await screen.findByRole("link", { name: "Change in organisation settings" });
    expect(link.getAttribute("href")).toBe("/admin/settings/organisation");
  });

  // Z-52b (KL-121): a change dated ahead, as the Effective-From header.
  it("dates a payroll settings change ahead", async () => {
    const { api, calls } = settingsApi((c) =>
      c.method === "PUT"
        ? [200, { ...defaults, defaultRegime: "old" }]
        : c.url === "/policy-settings"
          ? [200, { data: [{ area: "payroll", title: "Payroll settings and salary components", lock: null, schedulable: true, closedThrough: "2026-11-30" }] }]
          : undefined,
    );
    render(<PayrollSettings api={api} canManage today="2026-12-23" />);
    await userEvent.click(await screen.findByRole("radio", { name: "Old regime" }));
    await userEvent.click(await screen.findByRole("radio", { name: "From a later day" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2027-04-01" } });
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("Payroll settings saved. It applies from 1 Apr 2027");
    expect(calls.find((c) => c.method === "PUT")?.headers.get("Effective-From")).toBe("2027-04-01");
  });

  it("says the defaults are provisional until saved, and saves every setting", async () => {
    const { api, calls } = settingsApi((c) => (c.method === "PUT" ? [200, { ...defaults, payDay: 28, updatedAt: "2026-12-12T08:00:00Z" }] : undefined));
    const { container } = render(<PayrollSettings api={api} canManage />);
    expect(await screen.findByText(/provisional defaults/i)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("radio", { name: "Fixed 26 days" }));
    // The pay day applies only to a fixed-day rule (IMP-163).
    expect(screen.queryByLabelText("Pay day")).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "A fixed day" }));
    await userEvent.selectOptions(screen.getByLabelText("Pay day"), "28");
    await userEvent.click(screen.getByRole("checkbox", { name: /provident fund/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /^Deduct Employees' State Insurance/ }));
    await userEvent.selectOptions(screen.getByLabelText("Professional tax"), "KA");
    await userEvent.selectOptions(screen.getByLabelText("Labour Welfare Fund"), "KA");
    await userEvent.click(screen.getByRole("radio", { name: "Old regime" }));
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      payDay: 28,
      payableDaysBasis: "fixed_26",
      pfEnabled: true,
      esiEnabled: true,
      ptCode: "KA",
      lwfState: "KA",
      defaultRegime: "old",
      ...cycleDefaults,
      payDateRule: "fixed_day",
    });
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("Settings saved");
  });

  // IMP-163 (owner decisions 2026-12-16 items 7, 8, F3): the pay date rule, the inputs cutoff, the
  // rounding and the salary structure template, each editable, checked and provisional.
  it("edits the pay cycle and the template, refusing a negative Special allowance before sending", async () => {
    const { api, calls } = settingsApi((c) => (c.method === "PUT" ? [200, { ...defaults, updatedAt: "2026-12-16T08:00:00Z" }] : undefined));
    const { container } = render(<PayrollSettings api={api} canManage />);
    expect(await screen.findByText(/last working day of the month, by the company's working week/i)).toBeTruthy();
    expect(screen.getByText(/each salary component to the nearest rupee/i)).toBeTruthy();
    expect(screen.getByText("Basic 50% of monthly gross; HRA 50% of Basic (metro rate); Special allowance the balance.")).toBeTruthy();
    expect(screen.getAllByText("Provisional").length).toBeGreaterThan(0);
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.selectOptions(screen.getByLabelText("Inputs cutoff"), "20");
    expect(screen.getByText(/recorded after the 20th/)).toBeTruthy();
    const basicField = screen.getByLabelText("Basic (% of monthly gross)");
    await userEvent.clear(basicField);
    await userEvent.type(basicField, "80");
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    expect(screen.getAllByText(/Special allowance would be negative/).length).toBe(2);
    expect(screen.getByLabelText("HRA (% of Basic)").getAttribute("aria-invalid")).toBe("true");

    await userEvent.clear(basicField);
    await userEvent.type(basicField, "45");
    await userEvent.click(screen.getByRole("checkbox", { name: /counts as a metro/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /CTC includes the employer's PF and gratuity/ }));
    // Z-29a (KL-141): the run pays the leave policy's medical bonus, so this form no longer edits its
    // own (the field is kept in the body unchanged for older clients) and points to the leave policy.
    expect(screen.queryByLabelText("Maternity medical bonus (₹)")).toBeNull();
    expect(screen.getByText(/maternity medical bonus is set in Leave › Policy/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({
      payDateRule: "last_working_day",
      inputCutoffDay: 20,
      rounding: "nearest_rupee",
      templateBasicPercent: "45",
      templateHraPercent: "40.00",
      templateHraMetroPercent: "50.00",
      hraMetro: false,
      ctcIncludesEmployerCosts: false,
      gratuityPercent: "4.81",
      maternityMedicalBonus: "3500.00",
    });
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toMatch(/already approved keeps the values it used/);
  });

  // Z-22b (KL-103; the gratuity defaults of 2026-12-15, Q5): coverage is never switched off without a
  // reason, whose rules apply, the fifth-year rule and the interest on late gratuity.
  it("keeps gratuity coverage on unless a reason is given, with the rules, the fifth-year rule and the interest rate", async () => {
    const { api, calls } = settingsApi((c) => (c.method === "PUT" ? [200, { ...defaults, updatedAt: "2026-12-20T08:00:00Z" }] : undefined));
    const { container } = render(<PayrollSettings api={api} canManage />);
    const box = await screen.findByRole("region", { name: "Gratuity" });
    expect(within(box).getByText("12 people were employed on one day in the last 12 months. Chapter V applies at ten.")).toBeTruthy();
    expect((within(box).getByLabelText("Gratuity rules") as HTMLSelectElement).value).toBe("central");
    expect(within(box).queryByLabelText(/Why is the company not covered/)).toBeNull();
    await userEvent.click(within(box).getByRole("checkbox", { name: /Chapter V \(gratuity\) covers the company/ }));
    expect(within(box).getByText(/Coverage is never switched off automatically/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    expect(within(box).getByText("Give the reason in 3 to 500 characters.")).toBeTruthy();
    await userEvent.type(within(box).getByLabelText(/Why is the company not covered/), "A shop of nine, not notified");
    await userEvent.selectOptions(within(box).getByLabelText("Gratuity rules"), "maharashtra");
    await userEvent.click(within(box).getByRole("checkbox", { name: /fifth year/ }));
    const rate = within(box).getByLabelText("Interest on late gratuity (% a year)");
    await userEvent.clear(rate);
    await userEvent.type(rate, "9.5");
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({
      gratuityCovered: false,
      gratuityCoverageReason: "A shop of nine, not notified",
      gratuityRules: "maharashtra",
      gratuityFifthYearRule: false,
      gratuityInterestPercent: "9.5",
    });
    expect(calls.find((c) => c.method === "PUT")?.body).not.toHaveProperty("gratuityPeakHeadcount");
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("Settings saved");
  });

  it("puts the server's refusal on the field", async () => {
    const { api } = settingsApi((c) =>
      c.method === "PUT" ? [422, { code: "validation_failed", errors: [{ pointer: "/templateHraMetroPercent", code: "over_gross" }] }] : undefined,
    );
    render(<PayrollSettings api={api} canManage />);
    await userEvent.click(await screen.findByRole("button", { name: "Save settings" }));
    expect(await screen.findByText(/Special allowance would be negative/)).toBeTruthy();
    expect(screen.getByLabelText("HRA in a metro (% of Basic)").getAttribute("aria-invalid")).toBe("true");
  });

  it("shows the payroll settings read-only while an org admin has locked them, with who and why", async () => {
    const { api, calls } = settingsApi((c) =>
      c.url === "/policy-settings"
        ? [
            200,
            {
              data: [
                {
                  area: "payroll",
                  title: "Payroll settings and salary components",
                  statutory: true,
                  version: 3,
                  source: "Company setting",
                  canEdit: false,
                  canLock: false,
                  lock: { reason: "Month-end review", lockedBy: "Arjun Admin", lockedAt: "2026-12-16T05:00:00Z" },
                },
              ],
            },
          ]
        : undefined,
    );
    const { container } = render(<PayrollSettings api={api} canManage />);
    expect((await screen.findByRole("note")).textContent).toContain("Locked by Arjun Admin: Month-end review");
    expect(screen.getByText("Source: Company setting.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    expect((screen.getByLabelText("Basic (% of monthly gross)") as HTMLInputElement).disabled).toBe(true);
    // Inside the disabled fieldset, so not editable in the browser.
    expect(screen.getByLabelText("Inputs cutoff").matches(":disabled")).toBe(true);
    expect(screen.getByRole("checkbox", { name: /counts as a metro/ }).matches(":disabled")).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("states the scope of the Gujarat and West Bengal tables when they are chosen (IMP-099)", async () => {
    const { api } = settingsApi();
    render(<PayrollSettings api={api} canManage />);
    const pt = await screen.findByLabelText("Professional tax");
    await userEvent.selectOptions(pt, "GJ");
    expect(screen.getByText(/municipal corporation/i)).toBeTruthy();
    expect(pt.getAttribute("aria-describedby")).toBeTruthy();
    await userEvent.selectOptions(pt, "WB");
    expect(screen.getByText(/1 October 2026/)).toBeTruthy();
    await userEvent.selectOptions(pt, "MH");
    expect(screen.queryByText(/municipal corporation|1 October 2026/i)).toBeNull();
  });

  // UX-D-029: the components table's search and kind segment.
  it("filters the components by kind and by a search", async () => {
    render(<PayrollSettings api={settingsApi().api} canManage={false} />);
    const table = await screen.findByRole("table", { name: "Salary components" });
    const rows = () => within(table).getAllByRole("row").length - 1;
    const total = rows();
    const kind = screen.getByRole("radiogroup", { name: "Kind" });
    const earnings = within(kind).getByRole("radio", { name: /^Earnings \d+$/ });
    const n = Number(earnings.getAttribute("aria-label")!.split(" ")[1]);
    await userEvent.click(earnings);
    expect(earnings.getAttribute("aria-checked")).toBe("true");
    expect(rows()).toBe(n);
    expect(within(table).queryByText("Deduction")).toBeNull();
    await userEvent.click(within(kind).getByRole("radio", { name: /^All / }));
    expect(rows()).toBe(total);
    await userEvent.type(screen.getByRole("searchbox", { name: "Search components" }), "house rent");
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getByRole("cell", { name: "House rent allowance" })).toBeTruthy();
  });

  it("lists components and adds one, refusing a code in use", async () => {
    const { api, calls } = settingsApi((c) =>
      c.method === "POST" && c.url === "/payroll/components" ? [409, { code: "code_taken" }] : undefined,
    );
    render(<PayrollSettings api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Salary components" });
    expect(within(table).getByRole("cell", { name: "House rent allowance" })).toBeTruthy();
    expect(within(table).getByText("Inactive")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Add component" }));
    const dialog = screen.getByRole("dialog", { name: "Add a salary component" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Add component" }));
    expect(within(dialog).getByText("Give a code of capital letters and digits, up to 20.")).toBeTruthy();
    expect(within(dialog).getByText("Give the component a name.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("Code"), "HRA");
    await userEvent.type(within(dialog).getByLabelText("Name"), "Housing");
    await userEvent.selectOptions(within(dialog).getByLabelText("PF wages"), "excluded");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add component" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      code: "HRA",
      name: "Housing",
      kind: "earning",
      wageClass: "excluded",
      taxable: true,
    });
    expect(await within(dialog).findByText("Another component has this code.")).toBeTruthy();
  });

  it("makes a deduction's wage class none", async () => {
    const { api, calls } = settingsApi((c) => (c.method === "POST" ? [201, canteen] : undefined));
    render(<PayrollSettings api={api} canManage />);
    await userEvent.click(await screen.findByRole("button", { name: "Add component" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Code"), "CANTEEN");
    await userEvent.type(within(dialog).getByLabelText("Name"), "Canteen");
    await userEvent.selectOptions(within(dialog).getByLabelText("Kind"), "deduction");
    expect(within(dialog).queryByLabelText("PF wages")).toBeNull();
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Taxable" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Add component" }));
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ kind: "deduction", wageClass: "none", taxable: false });
  });

  it("edits a component's name, tax and whether it is active", async () => {
    const { api, calls } = settingsApi((c) => (c.method === "PUT" && c.url === "/payroll/components/c2" ? [200, { ...hra, active: false }] : undefined));
    render(<PayrollSettings api={api} canManage />);
    await userEvent.click(await screen.findByRole("button", { name: "Edit House rent allowance" }));
    const dialog = screen.getByRole("dialog", { name: "Edit HRA" });
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Active" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(calls.find((c) => c.url === "/payroll/components/c2")?.body).toEqual({ name: "House rent allowance", taxable: true, active: false });
  });

  it("shows components read-only, and no settings, to someone who may only view salaries", async () => {
    const { api, calls } = settingsApi();
    render(<PayrollSettings api={api} canManage={false} />);
    expect(await screen.findByRole("table", { name: "Salary components" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add component" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    expect(calls.some((c) => c.url === "/payroll/settings")).toBe(false);
  });
});

const standard = {
  id: "s1",
  name: "Standard",
  description: "Most salaried staff",
  active: true,
  ctcBasis: "gross",
  lines: [
    { componentId: "c1", code: "BASIC", name: "Basic", calc: "percent_ctc", value: "40" },
    { componentId: "c2", code: "HRA", name: "House rent allowance", calc: "percent_basic", value: "50" },
    { componentId: "c3", code: "SPECIAL", name: "Special allowance", calc: "balance", value: null },
  ],
};
const interns = { ...standard, id: "s2", name: "Interns", description: null, active: false, lines: [{ componentId: "c1", code: "BASIC", name: "Basic", calc: "fixed", value: "15000.00" }] };
const people = [
  {
    id: "e1",
    code: "ATS-000001",
    name: "Asha A",
    status: "active",
    branch: "Head office",
    joiningDate: "2026-01-05",
    exitDate: null,
    salary: { id: "r1", effectiveFrom: "2026-04-01", annualCtc: "1200000.00", monthlyCtc: "100000.00", structure: { id: "s1", name: "Standard" } },
  },
  { id: "e2", code: "ATS-000002", name: "Ravi S", status: "probation", branch: null, joiningDate: "2026-11-02", exitDate: null, salary: null },
];

function salaryApi(over: (c: Call) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/payroll/salary-structures" && c.method === "GET") return [200, { data: [standard, interns] }];
    if (c.url === "/payroll/components") return [200, { data: [basic, hra, special, canteen] }];
    if (c.url === "/payroll/employees") return [200, { data: people }];
    return [404];
  });
}

describe("SalaryStructures", () => {
  it("shows a structure's rules and previews a CTC", async () => {
    const { api, calls } = salaryApi((c) =>
      c.url === "/payroll/salary-preview"
        ? [
            200,
            {
              annualCtc: "1200000.00",
              monthlyCtc: "100000.00",
              ctcBasis: "gross",
              monthlyGross: "100000.00",
              employerPf: "0.00",
              employerEsi: "0.00",
              gratuity: "0.00",
              rounding: "0.00",
              lines: [
                { componentId: "c1", code: "BASIC", name: "Basic", monthly: "40000.00" },
                { componentId: "c2", code: "HRA", name: "House rent allowance", monthly: "20000.00" },
                { componentId: "c3", code: "SPECIAL", name: "Special allowance", monthly: "40000.00" },
              ],
            },
          ]
        : undefined,
    );
    const { container } = render(<SalaryStructures api={api} canManage />);
    const rules = await screen.findByRole("table", { name: "Standard: components" });
    expect(within(rules).getByRole("cell", { name: "40% of CTC" })).toBeTruthy();
    expect(within(rules).getByRole("cell", { name: "50% of Basic" })).toBeTruthy();
    expect(within(rules).getByRole("cell", { name: "The rest of the CTC" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.type(screen.getByLabelText("Annual CTC (₹)"), "1200000");
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(calls.find((c) => c.url === "/payroll/salary-preview")?.body).toEqual({ annualCtc: "1200000.00", structureId: "s1" });
    const preview = await screen.findByRole("table", { name: "Preview for ₹12,00,000 a year" });
    expect(within(preview).getAllByRole("cell", { name: "₹40,000" })).toHaveLength(2);
    expect(within(preview).getAllByRole("cell", { name: "₹4,80,000" })).toHaveLength(2);
    expect(within(preview).getByRole("cell", { name: "₹2,40,000" })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: /Interns/ }));
    expect(await screen.findByRole("table", { name: "Interns: components" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "₹15,000 a month" })).toBeTruthy();
  });

  // IMP-163 (owner decision 2026-12-16 item 7): a structure from the payroll settings' template,
  // with the month's split and CTC for a gross when one is given.
  it("adds a structure from the template and shows its split and CTC", async () => {
    const made = {
      ...standard,
      id: "s9",
      name: "Template staff",
      description: "From the template",
      ctcBasis: "with_employer_costs",
      lines: [
        { componentId: "c1", code: "BASIC", name: "Basic", calc: "percent_ctc", value: "50.00" },
        { componentId: "c2", code: "HRA", name: "House rent allowance", calc: "percent_basic", value: "50.00" },
        { componentId: "c3", code: "SPECIAL", name: "Special allowance", calc: "balance", value: null },
      ],
    };
    let tries = 0;
    const { api, calls } = salaryApi((c) => {
      if (c.url !== "/payroll/salary-structures/from-template") return undefined;
      tries += 1;
      if (tries === 1) return [409, { code: "name_taken" }];
      return [
        201,
        {
          structure: made,
          template: { basicPercent: "50.00", hraPercent: "50.00", metro: true },
          breakdown: {
            monthlyGross: "50000.00",
            basic: "25000.00",
            hra: "12500.00",
            special: "12500.00",
            employerPf: "1800.00",
            employerEsi: "0.00",
            gratuity: "1203.00",
            monthlyCtc: "53003.00",
            annualCtc: "636036.00",
          },
        },
      ];
    });
    render(<SalaryStructures api={api} canManage />);
    await userEvent.click(await screen.findByRole("button", { name: "From the template" }));
    const dialog = screen.getByRole("dialog", { name: "A structure from the template" });
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Add structure" }));
    expect(within(dialog).getByText("Give the structure a name.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("Name"), "Template staff");
    await userEvent.type(within(dialog).getByLabelText("Monthly gross to show (₹, optional)"), "0");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add structure" }));
    expect(within(dialog).getByText("Give the monthly gross in rupees, above zero.")).toBeTruthy();
    expect(calls.some((c) => c.url === "/payroll/salary-structures/from-template")).toBe(false);

    const gross = within(dialog).getByLabelText("Monthly gross to show (₹, optional)");
    await userEvent.clear(gross);
    await userEvent.type(gross, "50000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add structure" }));
    expect(calls.find((c) => c.url === "/payroll/salary-structures/from-template")?.body).toEqual({ name: "Template staff", monthlyGross: "50000" });
    expect(await within(dialog).findByText(SETUP_WORDS.name_taken!)).toBeTruthy();

    await userEvent.click(within(dialog).getByRole("button", { name: "Add structure" }));
    const status = await within(dialog).findByRole("status");
    expect(status.textContent).toContain("Basic 50% of gross, HRA 50% of Basic (metro rate)");
    expect(within(status).getByText("₹53,003")).toBeTruthy();
    expect(within(status).getByText("₹1,203")).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("explains a CTC the structure can't split", async () => {    const { api } = salaryApi((c) => (c.url === "/payroll/salary-preview" ? [422, { errors: [{ pointer: "/annualCtc", code: "over_ctc" }] }] : undefined));
    render(<SalaryStructures api={api} canManage />);
    await userEvent.type(await screen.findByLabelText("Annual CTC (₹)"), "1000");
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText("The structure's fixed amounts come to more than this CTC.")).toBeTruthy();
  });

  it("adds a structure with its lines, and refuses a percentage of basic without a BASIC line", async () => {
    const { api, calls } = salaryApi((c) =>
      c.method === "POST" && c.url === "/payroll/salary-structures" ? [422, { errors: [{ pointer: "/lines", code: "no_basic" }] }] : undefined,
    );
    render(<SalaryStructures api={api} canManage />);
    await userEvent.click(await screen.findByRole("button", { name: "New structure" }));
    const dialog = screen.getByRole("dialog", { name: "New salary structure" });
    await userEvent.type(within(dialog).getByLabelText("Name"), "Leadership");
    await userEvent.selectOptions(within(dialog).getByLabelText("Component 1"), "c2");
    await userEvent.selectOptions(within(dialog).getByLabelText("Rule 1"), "percent_basic");
    await userEvent.type(within(dialog).getByLabelText("Value 1"), "50");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add line" }));
    await userEvent.selectOptions(within(dialog).getByLabelText("Component 2"), "c3");
    await userEvent.selectOptions(within(dialog).getByLabelText("Rule 2"), "balance");
    expect(within(dialog).queryByLabelText("Value 2")).toBeNull();
    expect(within(within(dialog).getByLabelText("Component 1")).queryByRole("option", { name: "Canteen" })).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save structure" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      name: "Leadership",
      description: null,
      active: true,
      ctcBasis: "gross",
      lines: [
        { componentId: "c2", calc: "percent_basic", value: "50" },
        { componentId: "c3", calc: "balance", value: null },
      ],
    });
    expect(await within(dialog).findByText("A percentage of basic needs a BASIC line that is not itself a percentage of basic.")).toBeTruthy();
  });

  it("lets a viewer read structures without previews or changes", async () => {
    render(<SalaryStructures api={salaryApi().api} canManage={false} />);
    expect(await screen.findByRole("table", { name: "Standard: components" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New structure" })).toBeNull();
    expect(screen.queryByLabelText("Annual CTC (₹)")).toBeNull();
  });

  // UX-D-033, UX-D-034 (Salary.dc.html L2456, L2466): the Templates tab with its count, and the
  // template library with its header, count and a meta line for each structure.
  it("names the tabs as the design and lists the structures as a template library", async () => {
    render(<SalaryStructures api={salaryApi().api} canManage={false} />);
    const tab = await screen.findByRole("tab", { name: /^Templates/ });
    const lib = await screen.findByRole("navigation", { name: "Templates" });
    const n = within(lib).getAllByRole("listitem").length;
    expect(tab.textContent).toBe(`Templates${n}`);
    expect(within(lib).getByRole("heading", { name: "Templates" })).toBeTruthy();
    expect(within(lib).getAllByText(/^\d+ components?$/)).toHaveLength(n);
    expect(within(lib).getAllByRole("button")[0]!.getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("tab", { name: "Employees" })).toBeTruthy();
  });

  it("a search that matches nobody says so inside the list (UX-B-049)", async () => {
    const { api } = salaryApi(() => undefined);
    render(<SalaryStructures api={api} canManage />);
    await userEvent.click(await screen.findByRole("tab", { name: "Employees" }));
    await screen.findByRole("table", { name: "Employees' salaries" });
    await userEvent.type(screen.getByLabelText("Find an employee"), "zzz");
    // UX-B-049: said where the rows would be, as a status, not as a second card with an icon.
    expect(screen.getByText("No one matches").closest('[role="status"]')).not.toBeNull();
    expect(document.querySelector(".lucide-inbox")).toBeNull();
  });

  it("lists employees with the salary in force and records a revision", async () => {
    const { api, calls } = salaryApi((c) =>
      c.method === "POST" && c.url === "/employees/e2/salaries"
        ? [201, { id: "r9", effectiveFrom: "2026-11-02", annualCtc: "600000.00", monthlyCtc: "50000.00", ctcBasis: "gross", monthlyGross: "50000.00", employerPf: "0.00", employerEsi: "0.00", gratuity: "0.00", rounding: "0.00", reason: "Joining", structure: { id: "s1", name: "Standard" }, lines: [], createdAt: "2026-12-12T08:00:00Z" }]
        : undefined,
    );
    render(<SalaryStructures api={api} canManage />);
    await userEvent.click(await screen.findByRole("tab", { name: "Employees" }));
    const table = await screen.findByRole("table", { name: "Employees' salaries" });
    expect(within(table).getByRole("cell", { name: "₹12,00,000" })).toBeTruthy();
    expect(within(table).getByText("No salary recorded")).toBeTruthy();

    await userEvent.click(within(table).getByRole("button", { name: "Revise the salary of Ravi S" }));
    const dialog = screen.getByRole("dialog", { name: "Salary revision for Ravi S" });
    expect((within(dialog).getByLabelText("Effective from") as HTMLInputElement).value).toBe("2026-11-02");
    expect(within(within(dialog).getByLabelText("Structure")).queryByRole("option", { name: "Interns" })).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save revision" }));
    expect(within(dialog).getByText("Enter the annual CTC in rupees, above zero.")).toBeTruthy();
    expect(within(dialog).getByText("Say why the salary changes.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("Annual CTC (₹)"), "600000");
    await userEvent.type(within(dialog).getByLabelText(/Reason/), "Joining");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save revision" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      structureId: "s1",
      annualCtc: "600000.00",
      effectiveFrom: "2026-11-02",
      reason: "Joining",
    });
    expect((await screen.findByRole("status", { name: "Salary recorded" })).textContent).toContain("Salary recorded for Ravi S");
  });

  it("explains refusals of a revision", async () => {
    const replies: [number, unknown][] = [
      [422, { errors: [{ pointer: "/somethingNew", code: "odd" }] }],
      [409, { code: "revision_exists" }],
      [422, { errors: [{ pointer: "/effectiveFrom", code: "before_joining" }] }],
      [403, { code: "forbidden" }],
    ];
    const { api } = salaryApi((c) => (c.method === "POST" && c.url === "/employees/e1/salaries" ? replies.shift() : undefined));
    render(<SalaryStructures api={api} canManage />);
    await userEvent.click(await screen.findByRole("tab", { name: "Employees" }));
    await userEvent.click(await screen.findByRole("button", { name: "Revise the salary of Asha A" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Annual CTC (₹)"), "1300000");
    await userEvent.type(within(dialog).getByLabelText(/Reason/), "Promotion");
    const save = within(dialog).getByRole("button", { name: "Save revision" });
    await userEvent.click(save);
    // A refusal on a field the form does not have still says something.
    expect(await within(dialog).findByRole("alert")).toBeTruthy();
    await userEvent.click(save);
    expect(await within(dialog).findByText("A revision from this date is already recorded. Choose another date.")).toBeTruthy();
    await userEvent.click(save);
    expect(await within(dialog).findByText("The date is on or after their joining date.")).toBeTruthy();
    await userEvent.click(save);
    expect(await within(dialog).findByText("You can't record your own salary, or you don't have permission to record salaries.")).toBeTruthy();
  });

  it("shows an employee's revision history", async () => {
    const { api } = salaryApi((c) =>
      c.url === "/employees/e1/salaries"
        ? [
            200,
            {
              data: [
                { id: "r1", effectiveFrom: "2026-04-01", annualCtc: "1200000.00", monthlyCtc: "100000.00", ctcBasis: "gross", monthlyGross: "100000.00", employerPf: "0.00", employerEsi: "0.00", gratuity: "0.00", rounding: "0.00", reason: "Annual revision", structure: { id: "s1", name: "Standard" }, lines: [], createdAt: "2026-03-20T08:00:00Z" },
                { id: "r0", effectiveFrom: "2026-01-05", annualCtc: "960000.00", monthlyCtc: "80000.00", ctcBasis: "gross", monthlyGross: "80000.00", employerPf: "0.00", employerEsi: "0.00", gratuity: "0.00", rounding: "0.00", reason: "Joining", structure: { id: "s1", name: "Standard" }, lines: [], createdAt: "2026-01-02T08:00:00Z" },
              ],
            },
          ]
        : undefined,
    );
    render(<SalaryStructures api={api} canManage={false} />);
    await userEvent.click(await screen.findByRole("tab", { name: "Employees" }));
    expect(screen.queryByRole("button", { name: /Revise the salary/ })).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: "Salary history of Asha A" }));
    const dialog = await screen.findByRole("dialog", { name: "Salary history of Asha A" });
    expect(await within(dialog).findByRole("cell", { name: "₹9,60,000" })).toBeTruthy();
    expect(within(dialog).getByRole("cell", { name: "Annual revision" })).toBeTruthy();
  });
});
