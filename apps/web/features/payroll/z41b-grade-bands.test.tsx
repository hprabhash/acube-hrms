// Z-41b (KL-118; IMP-340): a CTC band per grade. Payroll settings list every grade with its band,
// set and cleared by payroll settings managers and refused while an org admin has locked payroll;
// a salary revision outside the person's grade band warns and still saves. Synthetic data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { GradeBands } from "./settings";
import { SalaryStructures } from "./salary";
import { bandWarning } from "./payroll-client";

const g1 = { grade: { id: "g1", code: "G1", name: "Associate", level: 1, status: "active" }, ctcMin: null, ctcMax: null };
const g2 = { grade: { id: "g2", code: "G2", name: "Senior", level: 2, status: "active" }, ctcMin: "600000.00", ctcMax: "900000.00" };

function bandsApi(over: (c: Call) => [number, unknown?] | undefined = () => undefined, locked = false) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/payroll/grade-bands" && c.method === "GET") return [200, { data: [g1, g2], locked }];
    return [404];
  });
}

describe("CTC bands by grade (Z-41b)", () => {
  it("words a salary outside the band, and nothing inside it", () => {
    const band = { gradeId: "g2", gradeCode: "G2", gradeName: "Senior", ctcMin: "600000.00", ctcMax: "900000.00" };
    expect(bandWarning("500000", band)).toBe("₹5,00,000 is below the G2 Senior band (₹6,00,000 to ₹9,00,000). You can still save it.");
    expect(bandWarning("950000.50", band)).toBe("₹9,50,000.50 is above the G2 Senior band (₹6,00,000 to ₹9,00,000). You can still save it.");
    expect(bandWarning("600000", band)).toBeNull();
    expect(bandWarning("900000", band)).toBeNull();
    expect(bandWarning("", band)).toBeNull();
    expect(bandWarning("700000", { ...band, ctcMin: null, ctcMax: null })).toBeNull();
    expect(bandWarning("700000", null)).toBeNull();
  });

  it("lists every grade with its band and sets one", async () => {
    const { api, calls } = bandsApi((c) =>
      c.method === "PUT" && c.url === "/payroll/grade-bands/g1" ? [200, { ...g1, ctcMin: "300000.00", ctcMax: "450000.00" }] : undefined,
    );
    const { container } = render(<GradeBands api={api} />);
    const table = await screen.findByRole("table", { name: "CTC bands by grade" });
    const rows = within(table).getAllByRole("row");
    expect(within(rows[1]!).getByText("No band")).toBeTruthy();
    expect(within(rows[2]!).getByText("₹6,00,000 to ₹9,00,000")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(within(table).getByRole("button", { name: "Set band of G1 Associate" }));
    const dialog = screen.getByRole("dialog", { name: "CTC band of G1 Associate" });
    await userEvent.type(within(dialog).getByLabelText("Lowest annual CTC (₹)"), "450000");
    await userEvent.type(within(dialog).getByLabelText("Highest annual CTC (₹)"), "300000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save band" }));
    expect(within(dialog).getByText("The highest CTC is at least the lowest.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);

    await userEvent.clear(within(dialog).getByLabelText("Lowest annual CTC (₹)"));
    await userEvent.type(within(dialog).getByLabelText("Lowest annual CTC (₹)"), "300000");
    await userEvent.clear(within(dialog).getByLabelText("Highest annual CTC (₹)"));
    await userEvent.type(within(dialog).getByLabelText("Highest annual CTC (₹)"), "450000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save band" }));
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ ctcMin: "300000.00", ctcMax: "450000.00" });
    expect((await screen.findByRole("status", { name: "Band saved" })).textContent).toContain("Band saved for G1 Associate");
  });

  it("clears a band", async () => {
    const { api, calls } = bandsApi((c) => (c.method === "DELETE" && c.url === "/payroll/grade-bands/g2" ? [204] : undefined));
    render(<GradeBands api={api} />);
    const table = await screen.findByRole("table", { name: "CTC bands by grade" });
    await userEvent.click(within(table).getByRole("button", { name: "Clear the band of G2 Senior" }));
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/payroll/grade-bands/g2")).toBe(true);
    expect((await screen.findByRole("status", { name: "Band cleared" })).textContent).toContain("Band cleared for G2 Senior");
  });

  it("changes nothing while an org admin has locked payroll", async () => {
    render(<GradeBands api={bandsApi(undefined, true).api} />);
    const table = await screen.findByRole("table", { name: "CTC bands by grade" });
    expect(screen.getByText("An org admin has locked the payroll settings, so bands do not change until they unlock them.")).toBeTruthy();
    expect(within(table).queryByRole("button")).toBeNull();
  });

  it("warns on a revision outside the person's grade band, and still saves", async () => {
    const people = [{ id: "e1", code: "ATS-000001", name: "Asha A", status: "active", branch: "Head office", joiningDate: "2026-01-05", exitDate: null, salary: null }];
    const standard = { id: "s1", name: "Standard", description: null, active: true, ctcBasis: "gross", lines: [] };
    const { api, calls } = routedApi((c) => {
      if (c.url === "/payroll/salary-structures" && c.method === "GET") return [200, { data: [standard] }];
      if (c.url === "/payroll/components") return [200, { data: [] }];
      if (c.url === "/payroll/employees") return [200, { data: people }];
      if (c.url === "/employees/e1/salaries" && c.method === "GET")
        return [200, { data: [], gradeBand: { gradeId: "g2", gradeCode: "G2", gradeName: "Senior", ctcMin: "600000.00", ctcMax: "900000.00" } }];
      if (c.url === "/employees/e1/salaries" && c.method === "POST")
        return [201, { id: "r9", effectiveFrom: "2026-01-05", annualCtc: "500000.00", monthlyCtc: "41666.67", ctcBasis: "gross", monthlyGross: "41666.67", employerPf: "0.00", employerEsi: "0.00", gratuity: "0.00", rounding: "0.00", reason: "Joining", structure: { id: "s1", name: "Standard" }, lines: [], createdAt: "2026-12-12T08:00:00Z" }];
      return [404];
    });
    render(<SalaryStructures api={api} canManage />);
    await userEvent.click(await screen.findByRole("tab", { name: "Employees' salaries" }));
    await userEvent.click(await screen.findByRole("button", { name: "Revise the salary of Asha A" }));
    const dialog = screen.getByRole("dialog", { name: "Salary revision for Asha A" });
    expect(await within(dialog).findByText("Grade G2 Senior: ₹6,00,000 to ₹9,00,000 a year.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("Annual CTC (₹)"), "500000");
    expect(within(dialog).getByText("₹5,00,000 is below the G2 Senior band (₹6,00,000 to ₹9,00,000). You can still save it.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText(/Reason/), "Joining");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save revision" }));
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ annualCtc: "500000.00" });
  });
});
