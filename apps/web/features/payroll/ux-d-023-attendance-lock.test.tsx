// UX-D-023 (Payroll.dc.html .pr-meta L1007-1015; owner decision D-80 (11)): the run's reference,
// like PR-2026-11-01, opens the header's metadata, and an approved monthly run says its month's
// attendance is locked from the approval. HR with attendance.manage for all branches unlocks it
// with a reason, and locks it again. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { PayrollRunPage } from "./run";

const totals = { employees: 214, gross: "150000.00", deductions: "6400.00", net: "143600.00", employerContributions: "6500.00", held: 0, heldNet: "0.00" };
type Lock = { lockedAt: string; unlock: { reason: string; unlockedBy: string | null; unlockedAt: string } | null } | null;
const detail = (status: string, attendanceLock: Lock) => ({
  id: "r1", reference: "PR-2026-11-01", kind: "regular", label: null, period: "2026-11", payDate: "2026-11-30", status,
  computedAt: "2026-11-27T08:00:00Z", computedBy: "Payroll", youComputed: false,
  approvedAt: status === "computed" ? null : "2026-11-26T09:00:00Z", approvedBy: status === "computed" ? null : "Checker",
  disbursedAt: null, disbursedBy: null, totals, unlock: null, problems: [], inputsChanged: [], inputCutoff: null, afterCutoff: [],
  counts: { lop: 0, joiners: 0, leavers: 0, held: 0, noSalary: 0, variable: 0 }, statutory: [], attendanceLock,
});

function page(first: Lock, status = "approved", over?: (c: Call) => Reply | undefined, canManageAttendance = true) {
  let lock = first;
  const fake = routedApi((c) => {
    const o = over?.(c);
    if (o) return o;
    if (c.url === "/payroll/runs/r1" && c.method === "GET") return [200, detail(status, lock)];
    if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
    if (c.url === "/attendance/locks/2026-11/unlock" && c.method === "POST") {
      lock = { lockedAt: lock!.lockedAt, unlock: { reason: (c.body as { reason: string }).reason, unlockedBy: "Meena HR", unlockedAt: "2026-12-02T05:00:00Z" } };
      return [204];
    }
    if (c.url === "/attendance/locks/2026-11/relock" && c.method === "POST") {
      lock = { lockedAt: lock!.lockedAt, unlock: null };
      return [204];
    }
    return [404];
  });
  const view = render(<PayrollRunPage api={fake.api} runId="r1" canManage={false} canApprove={false} canExportReports={false} canManageAttendance={canManageAttendance} />);
  return { ...fake, ...view };
}
const meta = async () => (await screen.findByText(/^Pay date/)).parentElement!;

describe("the run's reference and attendance lock (UX-D-023)", () => {
  it("opens the metadata with the reference, and says the month's attendance is locked from the approval", async () => {
    const { container } = page({ lockedAt: "2026-11-26T09:00:00Z", unlock: null });
    const m = await meta();
    expect(m.firstElementChild!.textContent).toBe("PR-2026-11-01");
    expect(within(m).getByText("Attendance locked 26 Nov 2026")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows no lock on a run not yet approved", async () => {
    page(null, "computed");
    const m = await meta();
    expect(m.textContent).toContain("PR-2026-11-01");
    expect(m.textContent).not.toMatch(/Attendance/);
    expect(screen.queryByRole("button", { name: /Unlock attendance/ })).toBeNull();
  });

  it("lets HR unlock the month with a reason, says who unlocked it, and lock it again", async () => {
    const user = userEvent.setup();
    const { calls } = page({ lockedAt: "2026-11-26T09:00:00Z", unlock: null });
    await user.click(await screen.findByRole("button", { name: "Unlock attendance" }));
    const dialog = screen.getByRole("dialog", { name: "Unlock November 2026 attendance" });
    await user.click(within(dialog).getByRole("button", { name: "Unlock" }));
    expect(within(dialog).getByText("Give the reason for unlocking.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Reason"), "Device punches arrived late");
    await user.click(within(dialog).getByRole("button", { name: "Unlock" }));
    expect(calls.find((c) => c.url === "/attendance/locks/2026-11/unlock")!.body).toEqual({ reason: "Device punches arrived late" });
    const m = await meta();
    expect(await within(m).findByText("Attendance unlocked by Meena HR")).toBeTruthy();
    expect(screen.getByTitle("Device punches arrived late")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Lock again" }));
    expect(calls.some((c) => c.url === "/attendance/locks/2026-11/relock")).toBe(true);
    expect(await within(await meta()).findByText("Attendance locked 26 Nov 2026")).toBeTruthy();
  });

  it("offers neither to someone without attendance.manage for all branches", async () => {
    page({ lockedAt: "2026-11-26T09:00:00Z", unlock: null }, "approved", undefined, false);
    await meta();
    expect(screen.queryByRole("button", { name: "Unlock attendance" })).toBeNull();
  });

  it("says why an unlock was refused, and keeps the dialog open", async () => {
    const user = userEvent.setup();
    page({ lockedAt: "2026-11-26T09:00:00Z", unlock: null }, "approved", (c) =>
      c.url === "/attendance/locks/2026-11/unlock" ? [409, { status: 409, code: "not_locked" }] : undefined,
    );
    await user.click(await screen.findByRole("button", { name: "Unlock attendance" }));
    const dialog = screen.getByRole("dialog", { name: "Unlock November 2026 attendance" });
    await user.type(within(dialog).getByLabelText("Reason"), "Late data");
    await user.click(within(dialog).getByRole("button", { name: "Unlock" }));
    expect(await within(dialog).findByText(/is not locked/)).toBeTruthy();
  });
});
