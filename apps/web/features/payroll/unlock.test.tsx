// Unlocking an approved payroll run (PAY-005, BR-APR-001, IMP-098). A payroll manager asks
// with a reason; an approver who did not ask approves (the run returns to draft) or declines
// with a note. The requester sees that it waits for someone else. A paid run says it stays
// locked. Refusals are worded for unlocking.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { PayrollRunPage } from "./run";
import { unlockRefusal } from "./payroll-client";

type Unlock = { id: string; reason: string; requestedBy: string; requestedAt: string; youRequested: boolean } | null;
const asked = (youRequested: boolean): Unlock => ({
  id: "u1",
  reason: "Bonus entered twice",
  requestedBy: "Pavithra Payroll",
  requestedAt: "2026-11-29T05:00:00Z",
  youRequested,
});
const runOf = (status: string, unlock: Unlock) => ({
  id: "r1", kind: "regular", label: null, period: "2026-11", payDate: "2026-11-30", status,
  computedAt: "2026-11-27T08:00:00Z", computedBy: "Payroll", youComputed: false,
  approvedAt: status === "draft" ? null : "2026-11-28T09:00:00Z", approvedBy: status === "draft" ? null : "Checker",
  disbursedAt: status === "disbursed" ? "2026-11-30T09:00:00Z" : null, disbursedBy: status === "disbursed" ? "Payroll" : null,
  totals: { employees: 2, gross: "200000.00", deductions: "10000.00", net: "190000.00", employerContributions: "5000.00", held: 0, heldNet: "0.00", released: 0, releasedNet: "0.00" },
  unlock, problems: [], inputsChanged: [], counts: { lop: 0, joiners: 0, leavers: 0, held: 0, noSalary: 0, variable: 0, noPan: 0 }, statutory: [],
});

function page({
  status = "approved",
  unlock = null as Unlock,
  canManage = false,
  canApprove = false,
  onPost = (url: string): [number, unknown?] => [200, url.endsWith("/approve") ? runOf("draft", null) : url.endsWith("/decline") ? runOf("approved", null) : runOf("approved", asked(true))],
} = {}) {
  let current = runOf(status, unlock);
  const { api, calls } = routedApi((c) => {
    if (c.url === "/payroll/runs/r1" && c.method === "GET") return [200, current];
    if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
    if (c.method === "POST" && c.url.startsWith("/payroll/runs/r1/unlock")) {
      const r = onPost(c.url);
      if (r[0] === 200) current = r[1] as typeof current;
      return r;
    }
    return [404];
  });
  return { calls, ...render(<PayrollRunPage api={api} runId="r1" canManage={canManage} canApprove={canApprove} />) };
}
const posts = (calls: { method: string; url: string; body?: unknown }[]) => calls.filter((c) => c.method === "POST");

describe("unlocking an approved payroll run", () => {
  it("lets a payroll manager ask, with a reason, and then shows the request waiting", async () => {
    const { calls, container } = page({ canManage: true });
    expect((await screen.findByText("Locked")).closest("[title]")?.getAttribute("title")).toBe("November locked · unlock needs an approver");
    await userEvent.click(screen.getByRole("button", { name: "Request unlock" }));
    const dialog = await screen.findByRole("dialog", { name: "Ask to unlock November 2026 payroll" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Request unlock" }));
    expect(within(dialog).getByText("Give a reason of 3 to 300 characters.")).toBeTruthy();
    expect(posts(calls)).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText("Reason"), "Bonus entered twice");
    await userEvent.click(within(dialog).getByRole("button", { name: "Request unlock" }));
    expect(posts(calls)[0]).toMatchObject({ url: "/payroll/runs/r1/unlock", body: { reason: "Bonus entered twice" } });
    expect(await screen.findByText("Unlock requested. An approver who didn't ask decides it.")).toBeTruthy();
    const request = screen.getByRole("region", { name: "Unlock request" });
    expect(request.textContent).toContain("You asked to unlock this run on 29 Nov 2026: Bonus entered twice.");
    expect(request.textContent).toContain("Another approver decides it.");
    expect(within(request).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "Request unlock" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("lets another approver approve: the run is open again", async () => {
    const { calls, container } = page({ unlock: asked(false), canApprove: true });
    const request = await screen.findByRole("region", { name: "Unlock request" });
    expect(request.textContent).toContain("Pavithra Payroll asked to unlock this run on 29 Nov 2026: Bonus entered twice.");
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(within(request).getByRole("button", { name: "Approve unlock" }));
    const dialog = await screen.findByRole("dialog", { name: "Unlock November 2026 payroll?" });
    expect(dialog.textContent).toContain("The run returns to draft. Compute it again, then it is approved again by someone who didn't compute it.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Unlock run" }));
    expect(posts(calls)[0]?.url).toBe("/payroll/runs/r1/unlock/approve");
    expect(await screen.findByText("Unlocked. The run is open for changes: compute it again, then approve.")).toBeTruthy();
    expect(await screen.findByText("Open for changes")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Unlock request" })).toBeNull();
  });

  it("lets another approver decline with a note", async () => {
    const { calls } = page({ unlock: asked(false), canApprove: true });
    const request = await screen.findByRole("region", { name: "Unlock request" });
    await userEvent.click(within(request).getByRole("button", { name: "Decline" }));
    const dialog = await screen.findByRole("dialog", { name: "Decline the unlock?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Decline unlock" }));
    expect(within(dialog).getByText("Give a reason of 3 to 300 characters.")).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("Reason for declining"), "Correct it through December");
    await userEvent.click(within(dialog).getByRole("button", { name: "Decline unlock" }));
    expect(posts(calls)[0]).toMatchObject({ url: "/payroll/runs/r1/unlock/decline", body: { note: "Correct it through December" } });
    expect(await screen.findByText("Unlock declined. The run stays locked.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Unlock request" })).toBeNull();
  });

  it("does not let the requester decide, even holding approval rights", async () => {
    page({ unlock: asked(true), canManage: true, canApprove: true });
    const request = await screen.findByRole("region", { name: "Unlock request" });
    expect(request.textContent).toContain("Another approver decides it.");
    expect(within(request).queryByRole("button")).toBeNull();
  });

  it("explains a refused request inside the dialog", async () => {
    page({ canManage: true, onPost: () => [409, { code: "bank_advice_exported" }] });
    await userEvent.click(await screen.findByRole("button", { name: "Request unlock" }));
    const dialog = await screen.findByRole("dialog", { name: "Ask to unlock November 2026 payroll" });
    await userEvent.type(within(dialog).getByLabelText("Reason"), "Bonus entered twice");
    await userEvent.click(within(dialog).getByRole("button", { name: "Request unlock" }));
    expect(await within(dialog).findByText(unlockRefusal("bank_advice_exported"))).toBeTruthy();
  });

  it("offers no unlock on a paid run, and says so", async () => {
    page({ status: "disbursed", canManage: true, canApprove: true });
    expect((await screen.findByText("Locked")).closest("[title]")?.getAttribute("title")).toBe("November locked · a paid run is corrected through arrears or an off-cycle run");
    expect(screen.queryByRole("button", { name: "Request unlock" })).toBeNull();
  });

  it("words every unlock refusal", () => {
    for (const code of ["not_approved", "run_paid", "bank_advice_exported", "hold_released", "later_run_approved", "unlock_pending", "no_unlock_request", "maker_checker"]) {
      expect(unlockRefusal(code)).not.toBe("");
    }
    expect(unlockRefusal("maker_checker")).toBe("You asked to unlock this run, so another approver decides it.");
  });
});
