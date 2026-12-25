// Z-24 (owner decision D-16b, 2026-12-20; PAY-003, PAY-004): a CTC that holds the employer's costs
// stays fixed when a statutory ceiling or rate changes. The salary screen lists every CTC salary the
// change would revise, with the gross and take-home before and after; payroll picks whom to revise
// and confirms in one step, and anyone left out keeps their gross. Synthetic data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { SalaryStructures } from "./salary";

const structure = { id: "s1", name: "Template staff", description: null, active: true, ctcBasis: "with_employer_costs", lines: [] };
const row = (id: string, code: string, name: string, own = false) => ({
  employee: { id, employeeCode: code, displayName: name },
  salaryId: `r-${id}`,
  effectiveFrom: "2026-08-01",
  annualCtc: "600000.00",
  currentGross: "47068.00",
  newGross: "46124.00",
  currentTakeHome: "45268.00",
  newTakeHome: "44324.00",
  ctcIfUnchanged: "611328.00",
  own,
});
const review = { effectiveFrom: "2026-09-17", data: [row("e1", "ATS-000001", "Asha A"), row("e2", "ATS-000088", "Leela M"), row("e3", "ATS-000077", "Pavithra P", true)] };

function reviewApi(confirm: () => [number, unknown?] = () => [201, { revised: 1 }]) {
  return routedApi((c) => {
    if (c.url === "/payroll/salary-structures" && c.method === "GET") return [200, { data: [structure] }];
    if (c.url === "/payroll/ctc-review" && c.method === "GET") return [200, c.search.includes("2026-08-15") ? { effectiveFrom: "2026-08-15", data: [] } : review];
    if (c.url === "/payroll/ctc-review" && c.method === "POST") return confirm();
    return [404];
  });
}

async function openReview(date: string) {
  await userEvent.click(await screen.findByRole("tab", { name: "After a statutory change" }));
  const field = screen.getByLabelText("The change takes effect on");
  await userEvent.clear(field);
  await userEvent.type(field, date);
  await userEvent.click(screen.getByRole("button", { name: "Review" }));
}

describe("CTC salaries after a statutory change (Z-24, D-16b)", () => {
  it("is only for those who manage salaries", async () => {
    const { api } = reviewApi();
    render(<SalaryStructures api={api} canManage={false} />);
    await screen.findByRole("tab", { name: /^Templates/ });
    expect(screen.queryByRole("tab", { name: "After a statutory change" })).toBeNull();
  });

  it("lists the salaries the change would revise, before and after, and revises those payroll confirms", async () => {
    const { api, calls } = reviewApi();
    const { container } = render(<SalaryStructures api={api} canManage />);
    await openReview("2026-09-17");
    const table = await screen.findByRole("table", { name: "CTC salaries the change would revise from 17 Sept 2026" });
    const asha = within(table).getByRole("row", { name: /Asha A/ });
    expect(within(asha).getByRole("cell", { name: "₹47,068" })).toBeTruthy();
    expect(within(asha).getByRole("cell", { name: "₹46,124" })).toBeTruthy();
    expect(within(asha).getByRole("cell", { name: "₹45,268" })).toBeTruthy();
    expect(within(asha).getByRole("cell", { name: "₹44,324" })).toBeTruthy();
    expect(within(asha).getByRole("cell", { name: "₹6,11,328" })).toBeTruthy();
    expect(screen.getByText(/Anyone you leave out keeps their gross/)).toBeTruthy();
    expect(screen.getByText(/before professional tax and income tax/)).toBeTruthy();
    // One's own salary is shown but not revised here.
    const own = within(table).getByRole("row", { name: /Pavithra P/ });
    expect((within(own).getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
    expect(within(own).getByText("Your own salary")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    // Everyone else is picked; Leela is left out.
    const leela = within(table).getByRole("checkbox", { name: "Revise Leela M" }) as HTMLInputElement;
    expect(leela.checked).toBe(true);
    await userEvent.click(leela);
    await userEvent.click(screen.getByRole("button", { name: "Revise 1 salary" }));
    expect(await screen.findByText("Say why the salaries change.")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Reason"), "PF wage ceiling raised");
    await userEvent.click(screen.getByRole("button", { name: "Revise 1 salary" }));
    expect(await screen.findByText("1 salary revised from 17 Sept 2026. Anyone left out keeps their gross.")).toBeTruthy();
    const sent = calls.find((c) => c.url === "/payroll/ctc-review" && c.method === "POST")?.body;
    expect(sent).toEqual({ effectiveFrom: "2026-09-17", reason: "PF wage ceiling raised", employees: ["e1"] });
  });

  it("says when nothing changes, and when the list changed since the review", async () => {
    const { api } = reviewApi(() => [409, { code: "review_changed" }]);
    render(<SalaryStructures api={api} canManage />);
    await openReview("2026-08-15");
    expect(await screen.findByText("No CTC salary changes from 15 Aug 2026.")).toBeTruthy();
    await openReview("2026-09-17");
    await screen.findByRole("table", { name: /CTC salaries the change would revise/ });
    await userEvent.type(screen.getByLabelText("Reason"), "PF wage ceiling raised");
    await userEvent.click(screen.getByRole("button", { name: "Revise 2 salaries" }));
    expect(await screen.findByText("The salaries to revise have changed since the review. Review them again.")).toBeTruthy();
  });
});
