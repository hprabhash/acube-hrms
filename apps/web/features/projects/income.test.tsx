// Z-36 (owner decision D-26 (4) to (9)): project income from approved hours times the rate in force,
// pending apart, per currency and never converted, with billable claims beside; on each project's
// page and company-wide by client, project and month, with export; billing access only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { IncomeView, ProjectIncome } from "./income";
import { financialYear, groupIncome, incomeTotals } from "./income-logic";
import { assignmentConflict, assignmentFieldText } from "./assignment-rules";

const ref = (k: string, name: string) => ({ id: k, code: k, name });
const row = (month: string, p: string, c: string, currency: string, approvedHours: number, approvedAmount: string, pendingHours: number, pendingAmount: string) => ({
  month,
  client: ref(c, `Client ${c}`),
  project: ref(p, `Project ${p}`),
  currency,
  approvedHours,
  approvedAmount,
  pendingHours,
  pendingAmount,
});
const rows = [
  row("2026-05", "P1", "C1", "INR", 8, "8000.00", 0, "0.00"),
  row("2026-06", "P1", "C1", "INR", 4, "4800.00", 6, "7200.00"),
  row("2026-06", "P2", "C1", "USD", 2, "80.00", 0, "0.00"),
  row("2026-06", "P3", "C2", "INR", 10, "5000.00", 0, "0.00"),
];
const expenses = [{ client: ref("C1", "Client C1"), project: ref("P1", "Project P1"), verified: "1200.00", waiting: "750.00", claims: 3, people: 1 }];

describe("income logic", () => {
  it("takes the financial year of a day, April to March", () => {
    expect(financialYear("2026-12-22")).toEqual({ from: "2026-04-01", to: "2027-03-31", label: "2026–27" });
    expect(financialYear("2027-02-01").from).toBe("2026-04-01");
    expect(financialYear("2027-04-01").label).toBe("2027–28");
  });

  it("totals each currency apart, never converting", () => {
    expect(incomeTotals(rows)).toEqual([
      { currency: "INR", approvedHours: 22, approved: "17800.00", pendingHours: 6, pending: "7200.00" },
      { currency: "USD", approvedHours: 2, approved: "80.00", pendingHours: 0, pending: "0.00" },
    ]);
  });

  it("groups by client, project or month, keeping currencies apart", () => {
    const show = (by: "client" | "project" | "month") => groupIncome(rows, by).map((g) => `${g.label} ${g.currency} ${g.approved}`);
    expect(show("client")).toEqual(["Client C1 INR 12800.00", "Client C1 USD 80.00", "Client C2 INR 5000.00"]);
    expect(show("project")).toEqual(["Project P1 INR 12800.00", "Project P2 USD 80.00", "Project P3 INR 5000.00"]);
    expect(show("month")).toEqual(["May 2026 INR 8000.00", "Jun 2026 INR 9800.00", "Jun 2026 USD 80.00"]);
  });
});

describe("assignment rules in words", () => {
  it("explains each refusal", () => {
    expect(assignmentConflict("project_closed")).toBe("This project is closed. It takes no new assignments.");
    expect(assignmentConflict("employee_left")).toBe("This person has left the company.");
    expect(assignmentConflict("overlapping_assignment")).toBe("This person already has an assignment on this project for some of these dates.");
    expect(assignmentFieldText("before_project_start")).toBe("Start on or after the project's start date.");
    expect(assignmentFieldText("after_last_day")).toBe("Use a date on or before this person's last working day.");
    expect(assignmentFieldText("other")).toBeUndefined();
  });
});

describe("ProjectIncome", () => {
  it("shows a project's income by month, pending apart, totals per currency and claims beside", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/projects/P1/billing/income" ? [200, { from: "2026-04-01", to: "2027-03-31", rows: rows.slice(0, 2), expenses }] : [500]));
    const { container } = render(<ProjectIncome api={api} projectId="P1" today="2026-12-22" />);
    const table = await screen.findByRole("table", { name: "Income by month" });
    const lines = within(table).getAllByRole("row").map((r) => r.textContent);
    expect(lines[1]).toMatch(/May 2026.*8.*₹8,000\.00/);
    expect(lines[2]).toMatch(/Jun 2026.*4.*₹4,800\.00.*6.*₹7,200\.00/);
    expect(screen.getByText("INR: ₹12,800.00 earned from approved hours; ₹7,200.00 waiting for approval.")).toBeTruthy();
    expect(screen.getByText("Billable expense claims, shown apart and never added: ₹1,200.00 verified, ₹750.00 waiting.")).toBeTruthy();
    expect(calls[0]!.search).toBe("?from=2026-04-01&to=2027-03-31");
    await userEvent.selectOptions(screen.getByLabelText("Financial year"), "2025");
    await screen.findByRole("table", { name: "Income by month" });
    expect(calls.at(-1)!.search).toBe("?from=2025-04-01&to=2026-03-31");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when there is no income", async () => {
    const { api } = routedApi(() => [200, { from: "2026-04-01", to: "2027-03-31", rows: [], expenses: [] }]);
    render(<ProjectIncome api={api} projectId="P1" today="2026-12-22" />);
    expect(await screen.findByText("No income in 2026–27")).toBeTruthy();
  });
});

describe("IncomeView", () => {
  const api = () => routedApi((c) => (c.url === "/billing/income" ? [200, { from: "2026-04-01", to: "2027-03-31", rows, expenses }] : c.url === "/reports/exports" ? [200, { exportId: "x1", fileId: "f1", fileName: "project-income-2026-04-01-to-2027-03-31.csv", rows: 4, expiresAt: "2026-12-23T10:00:00Z" }] : c.url === "/billing/assignments-without-rate" ? [200, { onDate: "2026-12-22", data: [{ assignmentId: "a1", projectId: "P1", employeeId: "e1" }, { assignmentId: "a2", projectId: "P2", employeeId: "e2" }] }] : [500]));

  it("shows the company's income by client, project or month, per currency", async () => {
    const { api: a } = api();
    const { container } = render(<IncomeView api={a} today="2026-12-22" canExport={false} />);
    const table = await screen.findByRole("table", { name: "Income by month and project" });
    expect(within(table).getAllByRole("row")).toHaveLength(5);
    expect(screen.getByText("INR: ₹17,800.00 earned from approved hours; ₹7,200.00 waiting for approval.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
    // PRJ-008: billable work without a rate is a warning, never a silent zero.
    expect(await screen.findByText("2 billable assignments have no rate today, so their hours earn nothing. Set the rates on each project's page.")).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Show by"), "client");
    const byClient = screen.getByRole("table", { name: "Income by client" });
    expect(within(byClient).getAllByRole("row")).toHaveLength(4);
    expect(within(byClient).getAllByRole("row")[1]!.textContent).toMatch(/Client C1.*12.*₹12,800\.00/);
    expect(screen.getByRole("table", { name: "Billable expense claims" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("exports the table through the reports export", async () => {
    const { api: a, calls } = api();
    render(<IncomeView api={a} today="2026-12-22" canExport openUrl={() => undefined} />);
    await screen.findByRole("table", { name: "Income by month and project" });
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await vi.waitFor(() => expect(calls.find((c) => c.url === "/reports/exports")?.body).toEqual({ report: "project_income", from: "2026-04-01", to: "2027-03-31" }));
  });
});
