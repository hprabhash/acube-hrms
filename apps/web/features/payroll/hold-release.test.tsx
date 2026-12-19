// Releasing a held salary after approval (PAY-005, IMP-090). In a locked run an approver
// releases a held salary, with a reason, and it is paid in the next bank advice batch. Run
// managers see that it was released but cannot release it. While the run is open the hold is
// removed instead. The run's totals count what was released, and a later bank advice batch
// is saved under its own name.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

const saved = vi.hoisted(() => ({ files: [] as { name: string; text: string }[] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/reports/reports-client", async (original) => ({
  ...(await original<typeof import("@/features/reports/reports-client")>()),
  download: (name: string, text: string) => saved.files.push({ name, text }),
}));

import { PayrollRunPage } from "./run";

const nila = { id: "e3", code: "ATS-000003", name: "Nila H" };
const ravi = { id: "e4", code: "ATS-000004", name: "Ravi U" };
const released = { reason: "Documents received", releasedBy: "Chitra Checker", releasedAt: "2026-12-02T06:30:00Z" };

const runOf = (status: string, totals: Record<string, unknown> = {}) => ({
  id: "r1", period: "2026-11", payDate: "2026-11-30", status, computedAt: "2026-11-27T08:00:00Z", computedBy: "Payroll", youComputed: false,
  approvedAt: status === "computed" ? null : "2026-11-28T09:00:00Z", approvedBy: status === "computed" ? null : "Checker", disbursedAt: null, disbursedBy: null,
  totals: { employees: 4, gross: "200000.00", deductions: "10000.00", net: "190000.00", employerContributions: "5000.00", held: 2, heldNet: "50000.00", released: 0, releasedNet: "0.00", ...totals },
  problems: [], inputsChanged: [], counts: { lop: 0, joiners: 0, leavers: 0, held: 2, noSalary: 0, variable: 0 }, statutory: [],
});
const holds = (nilaRelease: unknown = null) => ({
  variable: [],
  lossOfPay: [],
  arrears: [],
  holds: [
    { employee: nila, reason: "Documents pending", createdAt: "2026-11-20T08:00:00Z", release: nilaRelease },
    { employee: ravi, reason: "No bank account", createdAt: "2026-11-20T08:00:00Z", release: null },
  ],
});

function page({ status = "approved", canManage = false, canApprove = true, onRelease = (): [number, unknown?] => [200, holds(released)] } = {}) {
  let isReleased = false;
  const { api, calls } = routedApi((c) => {
    if (c.url === "/payroll/runs/r1" && c.method === "GET")
      return [200, runOf(status, isReleased ? { released: 1, releasedNet: "28200.00" } : {})];
    if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
    if (c.url === "/payroll/runs/r1/inputs") return [200, holds(isReleased ? released : null)];
    if (c.url === "/payroll/runs/r1/holds/e3/release" && c.method === "POST") {
      const r = onRelease();
      if (r[0] === 200) isReleased = true;
      return r;
    }
    return [404];
  });
  return { calls, ...render(<PayrollRunPage api={api} runId="r1" canManage={canManage} canApprove={canApprove} />) };
}

async function openHolds() {
  await userEvent.click(await screen.findByRole("tab", { name: /This month's changes/ }));
  await userEvent.click(await screen.findByRole("button", { name: /On hold/ }));
}

describe("releasing a held salary after approval", () => {
  beforeEach(() => {
    saved.files = [];
  });

  it("lets an approver release it with a reason, then shows it released", async () => {
    const { calls, container } = page();
    await openHolds();
    await userEvent.click(screen.getByRole("button", { name: "Release Nila H's salary for payment" }));
    const dialog = await screen.findByRole("dialog", { name: "Release Nila H's salary" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Release salary" }));
    expect(within(dialog).getByText("Give a reason of 3 to 300 characters.")).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText("Reason"), "Documents received");
    await userEvent.click(within(dialog).getByRole("button", { name: "Release salary" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ reason: "Documents received" });
    expect(await screen.findByText("Nila H's salary is released. It is paid in the next bank advice batch.")).toBeTruthy();
    expect(await screen.findByRole("cell", { name: "Released 2 Dec 2026 by Chitra Checker: Documents received" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Release Nila H's salary for payment" })).toBeNull();
    expect(await screen.findByText(/1 released \(₹28,200\)/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says why a release is refused and keeps the dialog open", async () => {
    page({ onRelease: () => [409, { code: "no_bank" }] });
    await openHolds();
    await userEvent.click(screen.getByRole("button", { name: "Release Nila H's salary for payment" }));
    const dialog = await screen.findByRole("dialog", { name: "Release Nila H's salary" });
    await userEvent.type(within(dialog).getByLabelText("Reason"), "Documents received");
    await userEvent.click(within(dialog).getByRole("button", { name: "Release salary" }));
    expect(await within(dialog).findByText("This employee has no primary bank account. Add one, then release the salary.")).toBeTruthy();
  });

  it("tells whoever computed the run that another approver releases it", async () => {
    page({ onRelease: () => [403, { code: "maker_checker" }] });
    await openHolds();
    await userEvent.click(screen.getByRole("button", { name: "Release Nila H's salary for payment" }));
    const dialog = await screen.findByRole("dialog", { name: "Release Nila H's salary" });
    await userEvent.type(within(dialog).getByLabelText("Reason"), "Documents received");
    await userEvent.click(within(dialog).getByRole("button", { name: "Release salary" }));
    expect(await within(dialog).findByText("You computed this run, so another approver releases its held salaries.")).toBeTruthy();
  });
  it("is not offered to run managers who do not approve, who still see the hold", async () => {
    page({ canManage: true, canApprove: false });
    await openHolds();
    expect(screen.getByRole("cell", { name: "Documents pending" })).toBeTruthy();
    expect(screen.getAllByRole("cell", { name: "Held" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /for payment/ })).toBeNull();
  });

  it("is not offered while the run is open, where the hold is removed instead", async () => {
    page({ status: "computed", canManage: true, canApprove: true });
    await openHolds();
    expect(screen.queryByRole("button", { name: /for payment/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove the hold on Nila H's salary" })).toBeTruthy();
  });
});

describe("the run's totals and later bank advice batches", () => {
  beforeEach(() => {
    saved.files = [];
  });

  it("saves a later batch under its own name", async () => {
    const batch2 = {
      reference: "SAL-202611-0B0B0B0B", sequence: 2, runId: "r1", period: "2026-11", payDate: "2026-11-30",
      createdAt: "2026-12-02T07:00:00Z", createdBy: "Pooja Payroll", count: 1, total: "28200.00",
      fileName: "payroll-bank-advice-2026-11-batch-2.csv", exportId: "x2", fileId: "f2", expiresAt: "2026-12-03T07:00:00Z",
    };
    const opened: string[] = [];
    const { api } = routedApi((c) => {
      if (c.url === "/payroll/runs/r1" && c.method === "GET") return [200, runOf("approved", { released: 1, releasedNet: "28200.00" })];
      if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
      if (c.url === "/payroll/runs/r1/bank-advice") return [200, batch2];
      if (c.url === "/files/f2/download-link") return [200, { url: "https://files.example/f2?sig=1", expiresAt: "2026-12-02T07:05:00Z" }];
      return [404];
    });
    render(<PayrollRunPage api={api} runId="r1" canManage canApprove={false} canExportBankAdvice openUrl={(u) => opened.push(u)} />);
    expect(await screen.findByText("To 3 bank accounts · 1 on hold (₹21,800) · 1 released (₹28,200)")).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "Bank advice (CSV download)" }));
    expect(await screen.findByText("Bank advice batch 2 saved as payroll-bank-advice-2026-11-batch-2.csv: 1 payment, ₹28,200, batch SAL-202611-0B0B0B0B. Only you can download it; it is deleted after 24 hours.")).toBeTruthy();
    expect(opened).toEqual(["https://files.example/f2?sig=1"]);
  });
});
