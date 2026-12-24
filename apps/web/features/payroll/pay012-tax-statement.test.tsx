// PAY-012 (IMP-385; Payslips.dc.html "Tax statement", L1515-1541, logic L2648-2672): the KPI strip,
// the computation with sections A-F and lines H-N, and the tax deducted each month. Against the
// fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Schemas } from "@acube/api-client";
import { routedApi, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyTaxStatement } from "./tax-statement";

type Statement = Schemas["TaxStatement"];

const months = (deducted: number, paid: string, projected: string) =>
  Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 3 + i, 1));
    const period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    return { period, tds: i < deducted ? paid : projected, deducted: i < deducted };
  });

const OLD: Statement = {
  taxYear: 2026,
  regime: "old",
  regimeDeclared: true,
  grossSalary: "1800000.00",
  otherIncome: "0.00",
  previousEmployment: { salary: "0.00", taxDeducted: "0.00" },
  hraExempt: "240000.00",
  professionalTax: "2500.00",
  standardDeduction: "50000.00",
  chapterVIA: "150000.00",
  homeLoanInterest: "200000.00",
  taxable: "1157500.00",
  slabTax: "159750.00",
  rebate: "0.00",
  surcharge: "0.00",
  cess: "6390.00",
  netTax: "166140.00",
  taxDeducted: "110760.00",
  monthsLeft: 4,
  perMonth: "13845.00",
  taxDue: "55380.00",
  months: months(8, "13845.00", "13845.00"),
};

const api = (reply: Reply | Statement) =>
  routedApi((c): Reply => (c.url === "/me/tax-statement" && c.method === "GET" ? (Array.isArray(reply) ? reply : [200, reply]) : [404])).api;

describe("My tax statement (PAY-012)", () => {
  it("shows the summary, the computation and the months", async () => {
    const user = userEvent.setup();
    const { container } = render(<MyTaxStatement api={api(OLD)} />);
    const summary = await screen.findByRole("region", { name: "Tax summary" });
    for (const [label, value] of [
      ["Net tax", "₹1,66,140"],
      ["Tax paid", "₹1,10,760"],
      ["Tax per month", "₹13,845"],
      ["Months left", "4"],
      ["Tax due", "₹55,380"],
    ] as [string, string][])
      expect(within(summary).getByText(label).nextElementSibling?.textContent).toContain(value);

    const calc = screen.getByRole("region", { name: "Income tax computation" });
    expect(within(calc).getByText(/Old regime/)).toBeTruthy();
    expect(within(calc).getByText(/provisional/i)).toBeTruthy();
    // A section opens to show its rows.
    const hra = within(calc).getByRole("button", { name: /Exemptions under section 10/ });
    expect(hra.getAttribute("aria-expanded")).toBe("false");
    expect(hra?.textContent).toContain("− ₹2,40,000");
    await user.click(hra);
    expect(hra.getAttribute("aria-expanded")).toBe("true");
    expect(within(calc).getByText("House rent allowance")).toBeTruthy();
    await user.click(within(calc).getByRole("button", { name: "Expand all" }));
    expect(within(calc).getByRole("button", { name: /Home loan interest/ }).getAttribute("aria-expanded")).toBe("true");
    expect(within(calc).getByRole("button", { name: "Collapse all" })).toBeTruthy();
    // The lines H to N.
    for (const [line, value] of [
      ["Standard deduction", "₹50,000"],
      ["Gross taxable income", "₹11,57,500"],
      ["Tax on income", "₹1,59,750"],
      ["Health & education cess", "₹6,390"],
      ["Net tax for the year", "₹1,66,140"],
    ] as [string, string][])
      expect(within(calc).getByText(line).closest("li")?.textContent).toContain(value);
    expect(within(calc).getByText(/Tax per month \(Dec – Mar\)/).closest("li")?.textContent).toContain("₹13,845");

    const tds = screen.getByRole("region", { name: "Tax deducted each month" });
    const items = within(tds).getAllByRole("listitem");
    expect(items).toHaveLength(12);
    expect(items[0]?.textContent).toContain("Apr 26");
    expect(items[0]?.textContent).toContain("Deducted");
    expect(items[11]?.textContent).toContain("Mar 27");
    expect(items[11]?.textContent).toContain("Projected");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("the new regime says what does not apply; no declaration says so", async () => {
    const user = userEvent.setup();
    render(
      <MyTaxStatement
        api={api({ ...OLD, regime: "new", regimeDeclared: false, hraExempt: "0.00", professionalTax: "0.00", chapterVIA: "0.00", homeLoanInterest: "0.00", standardDeduction: "75000.00" })}
      />,
    );
    const calc = await screen.findByRole("region", { name: "Income tax computation" });
    expect(within(calc).getByText(/New regime, by default/)).toBeTruthy();
    await user.click(within(calc).getByRole("button", { name: /Deductions under Chapter VI-A/ }));
    expect(within(calc).getByText(/don't apply under the new regime/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Declare your investments" }).getAttribute("href")).toBe("/me/payroll?tab=decl");
  });

  it("no salary and no employee record are explained", async () => {
    const { unmount } = render(<MyTaxStatement api={api([409, { status: 409, code: "no_salary", title: "No salary" }])} />);
    expect(await screen.findByText("No salary yet")).toBeTruthy();
    unmount();
    render(<MyTaxStatement api={api([409, { status: 409, code: "no_employee_record", title: "No record" }])} />);
    expect(await screen.findByText("No tax statement for this account")).toBeTruthy();
  });
});
