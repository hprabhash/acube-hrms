// IMP-190 (owner decision 2026-12-16 item 7; BR-PAY-002): a structure records whether its CTC is the
// gross or holds the employer's PF, ESI and gratuity. The screens say which, preview the gross left
// after the employer's costs, let a new structure choose its basis, and show the monthly gross in
// the salary history; Payroll settings gains the ESI-in-CTC switch. Synthetic data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PayrollSettings } from "./settings";
import { SalaryStructures, ruleWords } from "./salary";
import { SETUP_WORDS } from "./payroll-client";

const basic = { id: "c1", code: "BASIC", name: "Basic", kind: "earning", wageClass: "wages", taxable: true, active: true };
const hra = { id: "c2", code: "HRA", name: "House rent allowance", kind: "earning", wageClass: "excluded", taxable: true, active: true };
const special = { id: "c3", code: "SPECIAL", name: "Special allowance", kind: "earning", wageClass: "excluded", taxable: true, active: true };
const tplLines = [
  { componentId: "c1", code: "BASIC", name: "Basic", calc: "percent_ctc", value: "50.00" },
  { componentId: "c2", code: "HRA", name: "House rent allowance", calc: "percent_basic", value: "50.00" },
  { componentId: "c3", code: "SPECIAL", name: "Special allowance", calc: "balance", value: null },
];
const withCosts = { id: "s1", name: "Template staff", description: null, active: true, ctcBasis: "with_employer_costs", lines: tplLines };
const gross = { id: "s2", name: "Standard", description: null, active: true, ctcBasis: "gross", lines: tplLines };
const people = [
  {
    id: "e1",
    code: "ATS-000001",
    name: "Asha A",
    status: "active",
    branch: "Head office",
    joiningDate: "2026-01-05",
    exitDate: null,
    salary: { id: "r2", effectiveFrom: "2026-11-01", annualCtc: "600000.00", monthlyCtc: "50000.00", structure: { id: "s1", name: "Template staff" } },
  },
];
const salaryCosts = { ctcBasis: "with_employer_costs", monthlyGross: "46124.00", employerPf: "2767.00", employerEsi: "0.00", gratuity: "1109.00", rounding: "0.00" };

function salaryApi(over: (c: Call) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/payroll/salary-structures" && c.method === "GET") return [200, { data: [withCosts, gross] }];
    if (c.url === "/payroll/components") return [200, { data: [basic, hra, special] }];
    if (c.url === "/payroll/employees") return [200, { data: people }];
    return [404];
  });
}

describe("A CTC that holds the employer's costs (IMP-190)", () => {
  it("words a rule by the structure's basis", () => {
    expect(ruleWords("percent_ctc", "50.00", "with_employer_costs")).toBe("50% of gross");
    expect(ruleWords("balance", null, "with_employer_costs")).toBe("The rest of the gross");
    expect(ruleWords("percent_ctc", "40", "gross")).toBe("40% of CTC");
    expect(ruleWords("balance", null)).toBe("The rest of the CTC");
  });

  it("says what a structure's CTC covers and previews the gross left after the employer's costs", async () => {
    const { api } = salaryApi((c) =>
      c.url === "/payroll/salary-preview"
        ? [
            200,
            {
              annualCtc: "600000.00",
              monthlyCtc: "50000.00",
              ...salaryCosts,
              lines: [
                { componentId: "c1", code: "BASIC", name: "Basic", monthly: "23062.00" },
                { componentId: "c2", code: "HRA", name: "House rent allowance", monthly: "11531.00" },
                { componentId: "c3", code: "SPECIAL", name: "Special allowance", monthly: "11531.00" },
              ],
            },
          ]
        : undefined,
    );
    const { container } = render(<SalaryStructures api={api} canManage />);
    const rules = await screen.findByRole("table", { name: "Template staff: components" });
    expect(within(rules).getByRole("cell", { name: "50% of gross" })).toBeTruthy();
    expect(within(rules).getByRole("cell", { name: "The rest of the gross" })).toBeTruthy();
    expect(screen.getByText(/CTC includes the employer's PF, ESI where it applies, and gratuity/)).toBeTruthy();

    await userEvent.type(screen.getByLabelText("Annual CTC (₹)"), "600000");
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    const preview = await screen.findByRole("table", { name: "Preview for ₹6,00,000 a year" });
    expect(within(preview).getByRole("rowheader", { name: "Monthly gross" })).toBeTruthy();
    expect(within(preview).getByRole("cell", { name: "₹46,124" })).toBeTruthy();
    expect(within(preview).getByRole("cell", { name: "₹2,767" })).toBeTruthy();
    expect(within(preview).getByRole("cell", { name: "₹1,109" })).toBeTruthy();
    expect(within(preview).getByRole("rowheader", { name: "Rounding (not paid)" })).toBeTruthy();
    expect(within(preview).getByRole("cell", { name: "₹50,000" })).toBeTruthy();
    expect(screen.getByText(/EDLI and PF admin charges are not counted/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    // A gross-basis structure says so, and its preview has no cost rows.
    await userEvent.click(screen.getByRole("button", { name: /Standard/ }));
    expect(await screen.findByText(/CTC is the gross. The employer's PF, ESI and gratuity come on top./)).toBeTruthy();
    expect(within(screen.getByRole("table", { name: "Standard: components" })).getByRole("cell", { name: "50% of CTC" })).toBeTruthy();
  });

  it("explains a CTC that does not cover the employer's costs", async () => {
    const { api } = salaryApi((c) => (c.url === "/payroll/salary-preview" ? [422, { errors: [{ pointer: "/annualCtc", code: "under_costs" }] }] : undefined));
    render(<SalaryStructures api={api} canManage />);
    await userEvent.type(await screen.findByLabelText("Annual CTC (₹)"), "1000");
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText(SETUP_WORDS.under_costs!)).toBeTruthy();
  });

  it("lets a new structure choose its basis, and keeps an existing structure's basis fixed", async () => {
    const { api, calls } = salaryApi((c) =>
      c.url === "/payroll/salary-structures" && c.method === "POST"
        ? (calls.filter((x) => x.url === "/payroll/salary-structures" && x.method === "POST").length === 1
            ? [422, { errors: [{ pointer: "/lines", code: "needs_balance" }] }]
            : [201, { ...withCosts, id: "s9", name: "Hand built" }])
        : undefined,
    );
    render(<SalaryStructures api={api} canManage />);
    await userEvent.click(await screen.findByRole("button", { name: "New structure" }));
    const dialog = screen.getByRole("dialog", { name: "New salary structure" });
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.type(within(dialog).getByLabelText("Name"), "Hand built");
    await userEvent.selectOptions(within(dialog).getByLabelText("What the CTC covers"), "with_employer_costs");
    await userEvent.selectOptions(await within(dialog).findByLabelText("Component 1"), "c1");
    await userEvent.selectOptions(within(dialog).getByLabelText("Rule 1"), "percent_ctc");
    await userEvent.type(within(dialog).getByLabelText("Value 1"), "50");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save structure" }));
    expect(await within(dialog).findByText(SETUP_WORDS.needs_balance!)).toBeTruthy();
    const sent = calls.find((c) => c.url === "/payroll/salary-structures" && c.method === "POST")?.body as { ctcBasis?: string };
    expect(sent.ctcBasis).toBe("with_employer_costs");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save structure" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Edit structure" }));
    const edit = screen.getByRole("dialog", { name: /^Edit / });
    expect(within(edit).queryByLabelText("What the CTC covers")).toBeNull();
    expect(within(edit).getByText(/This is fixed once the structure exists/)).toBeTruthy();
  });

  it("says how the template's structure treats a CTC, and shows the employer's ESI", async () => {
    const { api } = salaryApi((c) =>
      c.url === "/payroll/salary-structures/from-template"
        ? [
            201,
            {
              structure: { ...withCosts, id: "s7", name: "Template staff 2" },
              template: { basicPercent: "50.00", hraPercent: "50.00", metro: true },
              breakdown: {
                monthlyGross: "20000.00",
                basic: "10000.00",
                hra: "5000.00",
                special: "5000.00",
                employerPf: "1200.00",
                employerEsi: "650.00",
                gratuity: "481.00",
                monthlyCtc: "22331.00",
                annualCtc: "267972.00",
              },
            },
          ]
        : undefined,
    );
    render(<SalaryStructures api={api} canManage />);
    await userEvent.click(await screen.findByRole("button", { name: "From the template" }));
    const dialog = screen.getByRole("dialog", { name: "A structure from the template" });
    await userEvent.type(within(dialog).getByLabelText("Name"), "Template staff 2");
    await userEvent.type(within(dialog).getByLabelText("Monthly gross to show (₹, optional)"), "20000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add structure" }));
    const status = await within(dialog).findByRole("status");
    expect(within(status).getByText("Employer ESI")).toBeTruthy();
    expect(within(status).getByText("₹650")).toBeTruthy();
    expect(status.textContent).toContain("sets aside the employer's PF, ESI where it applies, and gratuity from its CTC");
    expect(status.textContent).not.toContain("record the gross shown");
  });

  it("shows each revision's monthly gross in the salary history", async () => {
    const { api } = salaryApi((c) =>
      c.url === "/employees/e1/salaries"
        ? [
            200,
            {
              data: [
                { id: "r2", effectiveFrom: "2026-11-01", annualCtc: "600000.00", monthlyCtc: "50000.00", ...salaryCosts, structure: { id: "s1", name: "Template staff" }, reason: "Moved to the template", lines: [], createdAt: "2026-11-01T05:00:00Z" },
              ],
            },
          ]
        : undefined,
    );
    render(<SalaryStructures api={api} canManage />);
    await userEvent.click(await screen.findByRole("tab", { name: "Employees' salaries" }));
    await userEvent.click(await screen.findByRole("button", { name: /history/i }));
    const table = await screen.findByRole("table", { name: "Salary history" });
    expect(within(table).getByRole("columnheader", { name: "Monthly gross" })).toBeTruthy();
    expect(within(table).getByRole("cell", { name: "₹46,124" })).toBeTruthy();
    expect(within(table).getByRole("cell", { name: "₹50,000" })).toBeTruthy();
  });
});

describe("PayrollSettings: employer ESI in CTC (IMP-190)", () => {
  it("saves the ESI-in-CTC switch with the other values", async () => {
    const defaults = {
      payDay: 1, payableDaysBasis: "calendar", pfEnabled: true, esiEnabled: true, ptCode: null, lwfState: null, defaultRegime: "new", updatedAt: null,
      payDateRule: "last_working_day", inputCutoffDay: 25, rounding: "nearest_rupee", templateBasicPercent: "50.00", templateHraPercent: "40.00",
      templateHraMetroPercent: "50.00", hraMetro: true, ctcIncludesEmployerCosts: true, ctcIncludesEmployerEsi: true, gratuityPercent: "4.81", maternityMedicalBonus: "3500.00",
      gratuityCovered: true, gratuityCoverageReason: null, gratuityRules: "central", gratuityFifthYearRule: true, gratuityInterestPercent: "10.00", gratuityPeakHeadcount: 4,
    };
    const { api, calls } = routedApi((c) => {
      if (c.url === "/payroll/settings" && c.method === "PUT") return [200, { ...defaults, ...(c.body as object), updatedAt: "2026-12-16T08:00:00Z" }];
      if (c.url === "/payroll/settings") return [200, defaults];
      if (c.url === "/payroll/components") return [200, { data: [basic] }];
      return [404];
    });
    render(<PayrollSettings api={api} canManage />);
    const esi = await screen.findByRole("checkbox", { name: "CTC also includes the employer's ESI" });
    expect((esi as HTMLInputElement).checked).toBe(true);
    await userEvent.click(esi);
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("Settings saved. They apply from the next computed run");
    expect((calls.find((c) => c.method === "PUT")?.body as { ctcIncludesEmployerEsi: boolean }).ctcIncludesEmployerEsi).toBe(false);
  });
});
