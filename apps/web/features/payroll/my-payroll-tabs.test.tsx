// D-70 (UX-D-014; Payslips.dc.html L2548): My payroll's tabs, with the number of payslips in the
// latest tax year (the year the library opens on) on Payslips, and the proofs still to send on
// Proofs. A former employee has no Proofs tab, and their proofs are not asked for.
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { routedApi } from "@/lib/fake-api";
import { MyPayrollTabs } from "./my-payroll-tabs";

const slip = (period: string) => ({ lineId: `l-${period}`, kind: "regular", label: null, period, payDate: `${period}-28`, gross: "100000.00", deductions: "10000.00", net: "90000.00" });
const slips = [slip("2026-11"), slip("2026-10"), slip("2026-04"), slip("2026-03"), slip("2026-02")];
const proofs = {
  taxYear: 2026,
  regime: "old",
  proofsDue: "2027-01-15",
  deadlinePassed: false,
  yearClosed: false,
  items: [
    { section: "hra", item: null, declared: "216000.00", proof: null },
    { section: "d80e", item: null, declared: "30000.00", proof: null },
    { section: "d80g", item: null, declared: "0.00", proof: null },
  ],
};

describe("MyPayrollTabs", () => {
  it("counts this tax year's payslips and the proofs still to send", async () => {
    const { api } = routedApi((c) => (c.url === "/me/payslips" ? [200, { data: slips }] : c.url === "/me/tax-proofs" ? [200, proofs] : [500]));
    render(<MyPayrollTabs api={api} current="overview" former={false} />);
    const nav = screen.getByRole("navigation", { name: "My payroll" });
    expect(await within(nav).findByText("3")).toBeTruthy();
    expect(within(nav).getByRole("link", { name: /Payslips/ }).textContent).toBe("Payslips3");
    expect(await within(nav).findByText("2")).toBeTruthy();
    expect(within(nav).getByRole("link", { name: /Proofs/ }).textContent).toBe("Proofs2");
  });

  // UX-D-014 (Payslips.dc.html L2548): Salary and YTD follow Payslips, in the design's order.
  it("lists the tabs in the design's order", async () => {
    const { api } = routedApi((c) => (c.url === "/me/payslips" ? [200, { data: slips }] : c.url === "/me/tax-proofs" ? [200, proofs] : [500]));
    render(<MyPayrollTabs api={api} current="sal" former={false} />);
    const nav = screen.getByRole("navigation", { name: "My payroll" });
    await within(nav).findByText("3");
    expect(within(nav).getAllByRole("link").map((l) => l.textContent!.replace(/(?<=[a-z])\d+$/, ""))).toEqual([
      "Overview", "Payslips", "Salary", "YTD", "Declaration", "Proofs", "Tax statement", "Form 16", "Advance",
    ]);
    expect(within(nav).getByRole("link", { name: "Form 16" }).getAttribute("href")).toBe("/me/payroll?tab=f16");
    expect(within(nav).getByRole("link", { name: "Salary" }).getAttribute("href")).toBe("/me/payroll?tab=sal");
    expect(within(nav).getByRole("link", { name: "YTD" }).getAttribute("href")).toBe("/me/payroll?tab=ytd");
  });

  it("asks a former employee for no proofs and has no Proofs tab", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/me/payslips" ? [200, { data: slips }] : [500]));
    render(<MyPayrollTabs api={api} current="slips" former />);
    expect(await screen.findByText("3")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Proofs/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Advance" })).toBeNull(); // nothing to ask for after leaving
    expect(screen.getByRole("link", { name: "Form 16" })).toBeTruthy(); // the certificate still is
    expect(calls.some((c) => c.url === "/me/tax-proofs")).toBe(false);
  });
});
