// IMP-426 (live design session): My payroll. The current tab is brought into the strip on a phone;
// what is still to do comes first, on the Overview and on Proofs; the payslip's actions are at its
// top; the YTD year picker appears only when there is a choice; the tax statement does not call a
// past month without a payslip a projection, and names the certificate the year will have.
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TabLinks } from "@/components/app/kit";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyYtdTab } from "./my-salary-ytd";
import { MyTaxProofs } from "./my-tax-proofs";
import { MyPayroll, MyPayslips } from "./payslips";
import { MyTaxStatement } from "./tax-statement";

afterEach(() => vi.restoreAllMocks());

const slip = (period: string, over: Record<string, unknown> = {}) => ({
  lineId: `p-${period}`, kind: "regular", label: null, period, payDate: `${period}-28`,
  gross: "75000.00", deductions: "3000.00", net: "72000.00", tds: "0.00", held: false, ...over,
});
const statement = (over: Record<string, unknown> = {}) => ({
  taxYear: 2026, regime: "old", regimeDeclared: true, grossSalary: "900000.00", otherIncome: "0.00",
  previousEmployment: { salary: "0.00", taxDeducted: "0.00" }, hraExempt: "0.00", professionalTax: "0.00",
  standardDeduction: "50000.00", chapterVIA: "0.00", homeLoanInterest: "0.00", taxable: "850000.00",
  slabTax: "17428.00", rebate: "0.00", surcharge: "0.00", cess: "697.00", netTax: "18125.00",
  taxDeducted: "0.00", monthsLeft: 4, perMonth: "4531.00", taxDue: "18125.00",
  // Paid from September; December to March are the months left.
  months: Array.from({ length: 12 }, (_, i) => ({
    period: `${i < 9 ? 2026 : 2027}-${String(((i + 3) % 12) + 1).padStart(2, "0")}`,
    tds: i >= 8 ? "4531.00" : "0.00",
    deducted: i >= 5 && i < 8,
  })),
  ...over,
});

describe("the tab strip", () => {
  it("brings the current tab into view", () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { left: this.tagName === "A" ? 500 : 20 } as DOMRect;
    });
    const tabs = ["a", "b"].map((id) => ({ id, label: id, icon: "file" as const, href: `/${id}` }));
    render(<TabLinks label="Strip" current="b" tabs={tabs} />);
    expect(screen.getByRole("navigation", { name: "Strip" }).scrollLeft).toBe(456); // 24px from the edge
  });
});

describe("the Overview", () => {
  const overview = (st: Record<string, unknown>) =>
    routedApi((c) => {
      if (c.url === "/me/payslips") return [200, { data: [slip("2026-11"), slip("2026-10")] }];
      if (c.url.startsWith("/me/tax-statement")) return [200, st];
      if (c.url.startsWith("/me/tax-declaration")) return [200, { status: "submitted", submittedAt: "2026-04-30T10:00:00Z", editable: true, taxYear: 2026, values: { regime: "old" } }];
      if (c.url.startsWith("/me/tax-proofs")) return [200, { regime: "old", proofsDue: "2027-01-15", items: [{ section: "hra", item: null, declared: "1000.00", proof: null }] }];
      return [404];
    }).api;

  it("lists what is still to do before what is done", async () => {
    render(<MyPayroll api={overview(statement())} today="2026-12-20" />);
    const todo = await screen.findByRole("region", { name: "To do this year" });
    await within(todo).findByText("Submit investment proofs");
    expect(within(todo).getAllByRole("listitem")[0]!.textContent).toContain("Submit investment proofs");
  });

  it("draws no arc while no tax is paid", async () => {
    const { unmount } = render(<MyPayroll api={overview(statement())} today="2026-12-20" />);
    expect((await screen.findByRole("img", { name: "Tax paid 0 percent" })).querySelectorAll("circle")).toHaveLength(1);
    unmount();
    render(<MyPayroll api={overview(statement({ taxDeducted: "9062.50" }))} today="2026-12-20" />);
    expect((await screen.findByRole("img", { name: "Tax paid 50 percent" })).querySelectorAll("circle")).toHaveLength(2);
  });
});

describe("a payslip", () => {
  it("has its actions at the top, before the employee's details", async () => {
    const { api } = routedApi((c) =>
      c.url === "/me/payslips" ? [200, { data: [slip("2026-11")] }]
      : c.url === "/me/payslips/p-2026-11"
        ? [200, { ...slip("2026-11"), employee: { id: "e1", code: "A-1", name: "Asha A" }, pan: null, branch: null, designation: null, department: null, joiningDate: "2026-01-05", uan: null, bankAccount: null, periodDays: 30, paidDays: 30, lopDays: 0, netInWords: null, taxable: "75000.00", projectedTaxable: "525000.00", loanPerquisite: "0.00", items: [], employer: { epf: "917.00", eps: "2083.00", edli: "125.00", esi: "0.00", lwf: "0.00" },
            issuer: { legalName: null, registeredAddress: null, pan: null, tan: null, gstin: null, epfEstablishmentCode: null, esiEmployerCode: null, ptRegistration: null, lwfRegistration: null, shopsActRegistration: null } }]
        : [404],
    );
    const { container } = render(<MyPayslips api={api} organization="Acube" />);
    const actions = await screen.findByRole("group", { name: "Payslip actions" });
    const facts = screen.getByRole("group", { name: "Employee details" });
    expect(actions.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("YTD", () => {
  const ytd = (periods: string[]) => routedApi((c) => (c.url === "/me/payslips" ? [200, { data: periods.map((p) => slip(p)) }] : [404])).api;
  it("offers the tax year only when there is more than one", async () => {
    const { unmount } = render(<MyYtdTab api={ytd(["2026-11"])} today="2026-12-27" />);
    await screen.findByRole("table", { name: "Year-to-date summary, tax year 2026-27" });
    expect(screen.queryByLabelText("Tax year")).toBeNull();
    unmount();
    render(<MyYtdTab api={ytd(["2026-11", "2026-03"])} today="2026-12-27" />);
    expect(await screen.findByLabelText("Tax year")).toBeTruthy();
  });
});

describe("Proofs", () => {
  it("puts the proofs waiting on the employee first", async () => {
    const proof = (status: string) => ({ id: status, employee: { id: "e1", code: "A-1", name: "Asha A" }, taxYear: 2026, section: "c80", item: "elss", declared: "1000.00", claimed: "1000.00", verified: status === "verified" ? "1000.00" : null, status, reason: status === "needs_info" ? "Send the rest." : null, round: 1, version: 1, submittedAt: "2026-12-10T05:30:00Z", reviewedAt: null, files: [] });
    const { api } = routedApi(() => [200, { taxYear: 2026, regime: "old", proofsDue: "2027-02-15", deadlinePassed: false, yearClosed: false, items: [
      { section: "c80", item: "elss", declared: "1000.00", proof: proof("verified") },
      { section: "d80e", item: null, declared: "1000.00", proof: proof("submitted") },
      { section: "hra", item: null, declared: "1000.00", proof: proof("needs_info") },
      { section: "d80g", item: null, declared: "1000.00", proof: null },
    ] }]);
    render(<MyTaxProofs api={api} today="2026-12-15" />);
    expect((await screen.findAllByRole("article")).map((a) => within(a).getByRole("heading").textContent)).toEqual([
      "House rent (HRA)", "80G", "80C · Mutual funds (ELSS)", "80E",
    ]);
  });
});

describe("the tax statement", () => {
  it("does not call a past month without a payslip a projection, and names the year's certificate", async () => {
    const api = (st: unknown) => routedApi(() => [200, st]).api;
    const { unmount } = render(<MyTaxStatement api={api(statement())} />);
    const months = within(await screen.findByRole("region", { name: "Tax deducted each month" })).getAllByRole("listitem");
    expect(months[0]!.textContent).toBe("Apr 26—No payslip");
    expect(months[5]!.textContent).toBe("Sep 26₹0Deducted");
    expect(months[8]!.textContent).toBe("Dec 26₹4,531Projected");
    expect(screen.getByText(/Form 130 is the record/)).toBeTruthy();
    unmount();
    render(<MyTaxStatement api={api(statement({ taxYear: 2025 }))} />);
    expect(await screen.findByText(/Form 16 is the record/)).toBeTruthy();
  });
});
