// IMP-159: Admin › Approvals (the reminder and escalation days, delegation on or off; versioned,
// lockable) and the approver's delegations on the inbox page. Synthetic data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ApprovalSettingsForm, MyDelegations } from "./approvals";

const settings = (over: Record<string, unknown> = {}) => ({
  reminderWorkingDays: 2,
  escalationWorkingDays: 5,
  delegationEnabled: true,
  source: "Owner decision 2026-12-16 (item 14); provisional default (BR-APR-001)",
  version: '"1"',
  ...over,
});
const area = (lock: unknown = null) => ({
  data: [{ area: "approvals", title: "Approvals", lock, closedThrough: null, version: 0, changedBy: null, changedAt: null }],
});

describe("ApprovalSettingsForm", () => {
  // Z-31a (D-21): HR's second step for work from home and attendance corrections, off by default.
  it("turns on HR's second step for work from home and corrections", async () => {
    let saved = settings({ hrStepWorkFromHome: false, hrStepCorrections: false });
    const { api, calls } = routedApi((c) => {
      if (c.url === "/approval-settings" && c.method === "GET") return [200, saved, { etag: saved.version }];
      if (c.url === "/approval-settings" && c.method === "PUT") {
        saved = settings({ ...(c.body as object), source: "Company setting", version: '"2"' });
        return [200, saved, { etag: '"2"' }];
      }
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<ApprovalSettingsForm api={api} canManage />);
    const wfh = await screen.findByRole("checkbox", { name: /HR decides work from home as a second step/ });
    const corr = screen.getByRole("checkbox", { name: /HR decides attendance corrections as a second step/ });
    expect((wfh as HTMLInputElement).checked).toBe(false);
    expect((corr as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(/never decides both steps/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(wfh);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("Approval settings saved");
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({
      reminderWorkingDays: 2,
      escalationWorkingDays: 5,
      delegationEnabled: true,
      hrStepWorkFromHome: true,
      hrStepCorrections: false,
    });
  });

  it("shows the defaults with their source, saves a change with the version, and says a lock", async () => {
    let saved = settings();
    const { api, calls } = routedApi((c) => {
      if (c.url === "/approval-settings" && c.method === "GET") return [200, saved, { etag: saved.version }];
      if (c.url === "/approval-settings" && c.method === "PUT") {
        saved = settings({ ...(c.body as object), source: "Company setting", version: '"2"' });
        return [200, saved, { etag: '"2"' }];
      }
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<ApprovalSettingsForm api={api} canManage />);
    const reminder = await screen.findByLabelText("Remind the approver after (working days)");
    expect((reminder as HTMLInputElement).value).toBe("2");
    expect(screen.getByText(/Default set on 16 Dec 2026; provisional/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    const escalation = screen.getByLabelText("Escalate to HR after (working days)");
    await user.clear(escalation);
    await user.type(escalation, "2");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Escalate after the reminder: give more working days than the reminder's.")).toBeTruthy();
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);

    await user.clear(escalation);
    await user.type(escalation, "7");
    await user.click(screen.getByRole("checkbox", { name: /Let approvers delegate/ }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("Approval settings saved");
    const put = calls.find((c) => c.method === "PUT")!;
    // Z-31a (D-21): the form now always sends HR's second steps, unchanged here (off).
    expect(put.body).toEqual({ reminderWorkingDays: 2, escalationWorkingDays: 7, delegationEnabled: false, hrStepWorkFromHome: false, hrStepCorrections: false });
    expect(put.headers.get("if-match")).toBe('"1"');
    expect(await screen.findByText(/Company setting/)).toBeTruthy();
  });

  it("is read-only when an org admin has locked it, and when the caller cannot manage", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/approval-settings") return [200, settings()];
      if (c.url === "/policy-settings") return [200, area({ lockedBy: "Arun Admin", reason: "Agreed with the managers", lockedAt: "2026-12-16T05:00:00Z" })];
      return [500];
    });
    render(<ApprovalSettingsForm api={api} canManage />);
    expect(await screen.findByText(/Locked by Arun Admin: Agreed with the managers/)).toBeTruthy();
    expect((screen.getByLabelText("Remind the approver after (working days)") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("explains a lock set while the form was open", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/approval-settings" && c.method === "GET") return [200, settings()];
      if (c.url === "/approval-settings") return [409, { code: "setting_locked" }];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    render(<ApprovalSettingsForm api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("An org admin has locked this setting");
  });

  it("shows an error with a retry", async () => {
    const { api } = routedApi(() => [500]);
    render(<ApprovalSettingsForm api={api} canManage />);
    expect(await screen.findByRole("button", { name: /Try again/ })).toBeTruthy();
  });
});

describe("MyDelegations", () => {
  const delegation = (id: string, status: string, over: Record<string, unknown> = {}) => ({
    id,
    from: { id: "me", displayName: "Mohan Manager" },
    to: { id: "u2", displayName: "Divya Delegate" },
    startDate: "2026-12-20",
    endDate: "2026-12-24",
    reason: "Annual leave",
    status,
    createdAt: "2026-12-16T05:00:00Z",
    cancelledAt: null,
    ...over,
  });

  // Z-31c (KL-133): a running delegation is ended early; a delegate who no longer decides is said.
  it("ends a running delegation early, and says when the delegate no longer decides", async () => {
    let list = [delegation("d1", "active", { startDate: "2026-12-10", delegateCanDecide: false })];
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/approval-delegations" && c.method === "GET") return [200, { data: list, delegationEnabled: true }];
      if (c.url === "/me/approval-delegates") return [200, { data: [] }];
      if (c.url === "/me/approval-delegations/d1" && c.method === "DELETE") {
        list = list.map((d) => ({ ...d, status: "ended" }));
        return [204];
      }
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<MyDelegations api={api} meId="me" today="2026-12-16" />);
    const rows = await screen.findByRole("list", { name: "Your delegations" });
    expect(within(rows).getByText("Divya Delegate no longer decides approvals, so this delegation has no effect.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(rows).getByRole("button", { name: "End the delegation to Divya Delegate now" }));
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Delegation ended" })).textContent).toContain("Delegation ended. Divya Delegate no longer decides for you.");
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/me/approval-delegations/d1")).toBe(true);
  });

  it("lists, creates and cancels a delegation", async () => {
    let list = [delegation("d1", "active", { startDate: "2026-12-10" })];
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/approval-delegations" && c.method === "GET") return [200, { data: list, delegationEnabled: true }];
      if (c.url === "/me/approval-delegates") return [200, { data: [{ id: "u2", displayName: "Divya Delegate" }] }];
      if (c.url === "/me/approval-delegations" && c.method === "POST") {
        list = [delegation("d2", "scheduled"), ...list];
        return [201, list[0]];
      }
      if (c.url === "/me/approval-delegations/d2" && c.method === "DELETE") {
        list = list.map((d) => (d.id === "d2" ? { ...d, status: "cancelled" } : d));
        return [204];
      }
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<MyDelegations api={api} meId="me" today="2026-12-16" />);
    const rows = await screen.findByRole("list", { name: "Your delegations" });
    expect(within(rows).getByText(/Divya Delegate/)).toBeTruthy();
    expect(within(rows).getByText("Active now")).toBeTruthy();
    expect(within(rows).queryByRole("button", { name: /Cancel/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Delegate approvals" }));
    const dialog = await screen.findByRole("dialog", { name: "Delegate approvals" });
    await user.click(within(dialog).getByRole("button", { name: "Delegate" }));
    expect(within(dialog).getByText("Choose who decides for you.")).toBeTruthy();
    await user.selectOptions(within(dialog).getByLabelText("Delegate to"), "u2");
    await user.type(within(dialog).getByLabelText("From"), "2026-12-20");
    await user.type(within(dialog).getByLabelText("Until"), "2026-12-24");
    await user.type(within(dialog).getByLabelText("Reason"), "Annual leave");
    await user.click(within(dialog).getByRole("button", { name: "Delegate" }));
    expect((await screen.findByRole("status", { name: "Approvals delegated" })).textContent).toContain("Divya Delegate decides your approvals from 20 Dec 2026 to 24 Dec 2026");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ toUserId: "u2", startDate: "2026-12-20", endDate: "2026-12-24", reason: "Annual leave" });

    await user.click(await screen.findByRole("button", { name: "Cancel the delegation to Divya Delegate from 20 Dec 2026" }));
    expect((await screen.findByRole("status", { name: "Delegation cancelled" })).textContent).toContain("Delegation cancelled.");
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/me/approval-delegations/d2")).toBe(true);
  });

  it("undoes a delegation just made from its toast", async () => {
    let list: ReturnType<typeof delegation>[] = [];
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/approval-delegations" && c.method === "GET") return [200, { data: list, delegationEnabled: true }];
      if (c.url === "/me/approval-delegates") return [200, { data: [{ id: "u2", displayName: "Divya Delegate" }] }];
      if (c.url === "/me/approval-delegations" && c.method === "POST") {
        list = [delegation("d2", "scheduled")];
        return [201, list[0]];
      }
      if (c.url === "/me/approval-delegations/d2" && c.method === "DELETE") {
        list = [];
        return [204];
      }
      return [500];
    });
    const user = userEvent.setup();
    render(<MyDelegations api={api} meId="me" today="2026-12-16" />);
    await user.click(await screen.findByRole("button", { name: "Delegate approvals" }));
    const dialog = await screen.findByRole("dialog", { name: "Delegate approvals" });
    await user.selectOptions(within(dialog).getByLabelText("Delegate to"), "u2");
    await user.type(within(dialog).getByLabelText("From"), "2026-12-20");
    await user.type(within(dialog).getByLabelText("Until"), "2026-12-24");
    await user.type(within(dialog).getByLabelText("Reason"), "Annual leave");
    await user.click(within(dialog).getByRole("button", { name: "Delegate" }));
    const toast = await screen.findByRole("status", { name: "Approvals delegated" });
    await user.click(within(toast).getByRole("button", { name: "Undo" }));
    expect((await screen.findByRole("status", { name: "Delegation undone" })).textContent).toContain("Divya Delegate no longer decides for you.");
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/me/approval-delegations/d2")).toBe(true);
  });

  it("shows received delegations, explains an overlap, and says when delegation is off", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/me/approval-delegations" && c.method === "GET")
        return [200, { data: [delegation("d3", "scheduled", { from: { id: "u7", displayName: "Priya Nair" }, to: { id: "me", displayName: "Mohan Manager" } })], delegationEnabled: true }];
      if (c.url === "/me/approval-delegates") return [200, { data: [{ id: "u2", displayName: "Divya Delegate" }] }];
      if (c.method === "POST") return [409, { code: "overlapping_delegation" }];
      return [500];
    });
    const user = userEvent.setup();
    render(<MyDelegations api={api} meId="me" today="2026-12-16" />);
    expect(await screen.findByText(/You decide for Priya Nair/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Delegate approvals" }));
    const dialog = await screen.findByRole("dialog", { name: "Delegate approvals" });
    await user.selectOptions(within(dialog).getByLabelText("Delegate to"), "u2");
    await user.type(within(dialog).getByLabelText("From"), "2026-12-20");
    await user.type(within(dialog).getByLabelText("Until"), "2026-12-24");
    await user.type(within(dialog).getByLabelText("Reason"), "Annual leave");
    await user.click(within(dialog).getByRole("button", { name: "Delegate" }));
    expect(await within(dialog).findByText(/You already delegate for some of these days/)).toBeTruthy();
  });

  it("offers nothing to create when the company has turned delegation off", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/me/approval-delegations") return [200, { data: [], delegationEnabled: false }];
      if (c.url === "/me/approval-delegates") return [200, { data: [] }];
      return [500];
    });
    render(<MyDelegations api={api} meId="me" today="2026-12-16" />);
    expect(await screen.findByText("Your company has turned delegation off.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delegate approvals" })).toBeNull();
  });
});
