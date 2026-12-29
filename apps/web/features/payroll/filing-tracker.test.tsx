// Payroll › Statutory filings, the filing tracker (Z-28e; KL-157, KL-156 F3; Statutory.dc.html): the
// filings each approved payroll month brings, with the due dates of the statutory rule family
// filing_due (D-10), in Due, Filed and All tabs with an Authority filter (the Filter menu), the four KPIs, and "Mark
// filed" with the challan or receipt number (and a TDS deposit's BSR code for Form 130 Part B).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { FilingTracker } from "./filing-tracker";
import { filingStatus, referenceLabel } from "./filing-tracker-client";

const record = (over: Record<string, unknown> = {}) => ({
  filedOn: "2026-11-11",
  reference: "TRRN0001",
  bsrCode: null,
  paid: "4368.00",
  note: null,
  recordedBy: "Pavithra Payroll",
  recordedAt: "2026-11-11T10:00:00Z",
  ...over,
});
const filing = (kind: string, period: string, name: string, periodLabel: string, authority: string, dueDate: string, amount: string | null, rec: unknown = null) => ({
  kind,
  period,
  name,
  periodLabel,
  authority,
  dueDate,
  deducted: amount,
  record: rec,
});
const list = () => ({
  taxYear: "2026-27",
  provisional: true,
  source: "Income-tax Rules 2026 r.218, r.219; EPF Scheme para 38; ESI Regulations reg 31 (STATUTORY_RESEARCH_2026-12-21_FILING_DUE)",
  filings: [
    filing("tds_deposit", "2026-11", "TDS deposit (salary)", "November 2026", "Income Tax", "2026-12-07", "21046.00"),
    filing("pf", "2026-11", "PF (ECR and payment)", "November 2026", "EPFO", "2026-12-15", "4368.00"),
    filing("esi", "2026-11", "ESI contribution", "November 2026", "ESIC", "2026-12-15", "184.00"),
    filing("tds_statement", "2026-27-Q3", "TDS statement, Form 138", "Q3 (October to December)", "Income Tax", "2027-01-31", null),
    filing("pf", "2026-10", "PF (ECR and payment)", "October 2026", "EPFO", "2026-11-15", "4368.00", record()),
    filing("tds_deposit", "2026-10", "TDS deposit (salary)", "October 2026", "Income Tax", "2026-11-07", "23812.00",
      record({ filedOn: "2026-11-09", reference: "00012", bsrCode: "0510308", paid: "23812.00" })),
  ],
});

describe("filing tracker logic", () => {
  it("words each filing's status from today", () => {
    expect(filingStatus({ dueDate: "2026-12-07", record: null }, "2026-12-02")).toEqual({ tone: "warn", words: "Due in 5 days" });
    expect(filingStatus({ dueDate: "2026-12-02", record: null }, "2026-12-02")).toEqual({ tone: "warn", words: "Due today" });
    expect(filingStatus({ dueDate: "2026-11-30", record: null }, "2026-12-02")).toEqual({ tone: "error", words: "Overdue by 2 days" });
    expect(filingStatus({ dueDate: "2026-12-31", record: null }, "2026-12-02")).toEqual({ tone: "neutral", words: "Due in 29 days" });
    expect(filingStatus({ dueDate: "2026-11-15", record: record() }, "2026-12-02")).toEqual({ tone: "success", words: "Filed 11 Nov 2026" });
    expect(filingStatus({ dueDate: "2026-11-07", record: record({ filedOn: "2026-11-09" }) }, "2026-12-02")).toEqual({ tone: "warn", words: "Filed 9 Nov 2026, late" });
  });

  it("names the number each authority gives", () => {
    expect(referenceLabel("pf")).toBe("TRRN");
    expect(referenceLabel("esi")).toBe("Challan number");
    expect(referenceLabel("tds_deposit")).toBe("Challan serial number");
    expect(referenceLabel("tds_statement")).toBe("Token number (Form 138 receipt)");
    expect(referenceLabel("pt")).toBe("Challan number");
    expect(referenceLabel("lwf")).toBe("Receipt number");
  });
});

describe("FilingTracker", () => {
  it("draws the page's two columns with this month's challans from the same filings (UX-D-037)", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/payroll/filings" ? [200, list()] : [500]));
    const { container } = render(<FilingTracker api={api} today="2026-12-02" canRecord side={<section aria-label="Form 130 card">Form 130</section>} />);
    expect(screen.getByRole("region", { name: "Form 130 card" })).toBeTruthy();
    const card = screen.getByRole("region", { name: "This month's challans" });
    expect(within(card).getByRole("status", { name: "Loading challans" })).toBeTruthy();
    const rows = await within(card).findByRole("list", { name: "Challans, November 2026" });
    expect(within(rows).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "TDS deposit (salary)Income Tax · Due 7 Dec 2026₹21,046",
      "PF (ECR and payment)EPFO · Due 15 Dec 2026₹4,368",
      "ESI contributionESIC · Due 15 Dec 2026₹184",
    ]);
    expect(calls.filter((c) => c.url === "/payroll/filings")).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when no month has challans yet", async () => {
    const { api } = routedApi((c) => (c.url === "/payroll/filings" ? [200, { ...list(), filings: list().filings.filter((f) => f.kind === "tds_statement") }] : [500]));
    render(<FilingTracker api={api} today="2026-12-02" canRecord side={<p>Side</p>} />);
    const card = screen.getByRole("region", { name: "This month's challans" });
    expect(await within(card).findByText("No challans yet. They appear when a payroll run of the tax year is approved.")).toBeTruthy();
  });

  it("shows the KPIs and the filings due, filed or all, by authority", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/payroll/filings" ? [200, list()] : [500]));
    const user = userEvent.setup();
    const { container } = render(<FilingTracker api={api} today="2026-12-02" canRecord />);
    const kpis = await screen.findByRole("region", { name: "Filings at a glance" });
    expect(calls[0]?.search).toBe("?taxYear=2026");
    expect(within(kpis).getByText("Due in 7 days").parentElement?.textContent).toContain("TDS deposit (salary) · 7 Dec");
    expect(within(kpis).getByText("Due this month").parentElement?.textContent).toMatch(/3/);
    expect(within(kpis).getByText("Filed on time (tax year)").parentElement?.textContent).toContain("1 of 2 filings");
    expect(within(kpis).getByText("Filed on time (tax year)").parentElement?.textContent).toContain("50%");
    const table = screen.getByRole("table", { name: "Filings" });
    expect(within(table).getAllByRole("row")).toHaveLength(5); // the heading and four due
    expect(within(table).getByText("Due in 5 days")).toBeTruthy();
    expect(screen.getByText(/Provisional due dates/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("tab", { name: /Filed/ }));
    expect(within(screen.getByRole("table", { name: "Filings" })).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText("Filed 9 Nov 2026, late")).toBeTruthy();
    await user.click(screen.getByRole("tab", { name: /All/ }));
    // UX-D-036: the authority filter is the kit's Filter menu.
    screen.getByRole("button", { name: "Filter" }).focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: /Authority/ });
    await user.keyboard("{ArrowRight}");
    await screen.findByRole("menuitemcheckbox", { name: /EPFO/ });
    await user.keyboard("{Enter}{Escape}{Escape}");
    expect(screen.getByRole("button", { name: "Filter, 1 applied" })).toBeTruthy();
    expect(within(screen.getByRole("table", { name: "Filings" })).getAllByRole("row")).toHaveLength(3);
  }, 15000); // axe and the Filter menu: slow under a full run

  it("marks a TDS deposit filed with its challan and BSR code, checking them first", async () => {
    let put: Call | undefined;
    const { api } = routedApi((c) => {
      if (c.method === "PUT") {
        put = c;
        return [200, record({ filedOn: "2026-12-06", reference: "00031", bsrCode: "0510308", paid: "21046.00" })];
      }
      return c.url === "/payroll/filings" ? [200, list()] : [500];
    });
    const user = userEvent.setup();
    render(<FilingTracker api={api} today="2026-12-08" canRecord />);
    const table = await screen.findByRole("table", { name: "Filings" });
    await user.click(within(table).getByRole("button", { name: "Mark filed: TDS deposit (salary) for November 2026" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark TDS deposit (salary) filed" });
    await user.clear(within(dialog).getByLabelText("Filed on"));
    await user.type(within(dialog).getByLabelText("Filed on"), "2026-12-06");
    await user.type(within(dialog).getByLabelText("Challan serial number"), "00031");
    await user.type(within(dialog).getByLabelText("BSR code"), "05103");
    await user.click(within(dialog).getByRole("button", { name: "Mark filed" }));
    expect(within(dialog).getByText("Enter the bank's 7-digit BSR code.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("BSR code"), "08");
    await user.click(within(dialog).getByRole("button", { name: "Mark filed" }));
    await waitFor(() => expect(put?.url).toBe("/payroll/filings/tds_deposit/2026-11"));
    expect(put?.body).toEqual({ filedOn: "2026-12-06", reference: "00031", bsrCode: "0510308", paid: "21046.00" });
    expect((await screen.findByRole("status", { name: "Marked filed" })).textContent).toContain("TDS deposit (salary) for November 2026 marked filed.");
  });

  it("offers no marking without the permission", async () => {
    const { api } = routedApi((c) => (c.url === "/payroll/filings" ? [200, list()] : [500]));
    render(<FilingTracker api={api} today="2026-12-02" canRecord={false} />);
    const table = await screen.findByRole("table", { name: "Filings" });
    expect(within(table).queryByRole("button", { name: /Mark .* filed/ })).toBeNull();
  });
});
