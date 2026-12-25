// Security requests (04-04; IMP-199, KL-75): role grants that need a second approval. The server
// says what the viewer may do (mayDecide, mayCancel, viewerRole); the screen offers only that and
// shows every answer: approved, rejected with a reason, cancelled, already decided, refused.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { SecurityRequestsPanel } from "./security-requests";

type Req = Record<string, unknown>;
const base: Req = {
  id: "q1",
  role: { id: "r-hr", name: "HR" },
  roleVersion: 4,
  roleVersionNow: 4,
  target: { userId: "u-chitra", displayName: "Chitra C", email: "chitra@acube.example" },
  requestedBy: { userId: "u-asha", displayName: "Asha A" },
  requestedAt: "2026-12-07T04:42:00Z",
  allBranches: true,
  branches: [],
  triggers: ["C"],
  status: "pending",
  decidedBy: null,
  decidedAt: null,
  decisionReason: null,
  invalidationCause: null,
  mayDecide: true,
  mayCancel: false,
  viewerRole: "other",
};
const req = (over: Req = {}) => ({ ...base, ...over });

function server(list: Req[] | ((c: Call) => Req[]), on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/role-grant-requests") return [200, { data: typeof list === "function" ? list(c) : list }];
    return [500];
  });
}

async function review(user: ReturnType<typeof userEvent.setup>, name: RegExp | string = /Review Grant HR to Chitra C/) {
  await user.click(await screen.findByRole("button", { name }));
  return screen.getByRole("dialog");
}

describe("SecurityRequestsPanel", () => {
  it("lists pending requests with who, what and when, and has no accessibility violations", async () => {
    const { api, calls } = server([req(), req({ id: "q2", role: { id: "r-pay", name: "Payroll" }, allBranches: false, branches: [{ id: "b1", name: "Pune" }], triggers: ["B"] })]);
    const { container } = render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" />);
    const table = await screen.findByRole("table", { name: "Security requests" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[1]!.textContent).toMatch(/Grant HR/);
    expect(rows[1]!.textContent).toMatch(/All branches · version 4 · sensitive/);
    expect(rows[1]!.textContent).toMatch(/Chitra C/);
    expect(rows[1]!.textContent).toMatch(/Asha A/);
    expect(rows[1]!.textContent).toMatch(/7 Dec 2026, 10:12/);
    expect(rows[1]!.textContent).toMatch(/Pending/);
    expect(rows[2]!.textContent).toMatch(/Pune · version 4 · sensitive/);
    expect(calls[0]!.search).toBe("?status=pending");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows all requests, with their outcomes, when asked", async () => {
    const { api, calls } = server((c) =>
      c.search === "?status=all"
        ? [req({ status: "rejected", mayDecide: false, decidedBy: { userId: "u-dev", displayName: "Dev D" }, decisionReason: "Not needed" })]
        : [],
    );
    const user = userEvent.setup();
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("No pending security requests")).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "All" }));
    expect(await screen.findByText("Rejected")).toBeTruthy();
    expect(calls.at(-1)!.search).toBe("?status=all");
  });

  it("approves, bound to the role version shown, and reloads", async () => {
    let approved: unknown;
    let done = false;
    const { api } = server(
      () => (done ? [] : [req()]),
      (c) => {
        if (c.method === "POST" && c.url === "/role-grant-requests/q1/approve") {
          approved = c.body;
          done = true;
          return [204];
        }
        return undefined;
      },
    );
    const user = userEvent.setup();
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" />);
    const sheet = await review(user);
    expect(within(sheet).getByText("Approval binds role version 4")).toBeTruthy();
    expect(within(sheet).getByText(/Gives use of a sensitive permission/)).toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: "Approve" }));
    expect(approved).toEqual({ roleVersion: 4 });
    expect((await screen.findByRole("status", { name: "Request approved" })).textContent).toMatch(/Approved. Chitra C now has HR./);
    expect(await screen.findByText("No pending security requests")).toBeTruthy();
  });

  it("rejects only with a reason, counted to 500", async () => {
    let rejected: unknown;
    const { api } = server([req()], (c) => {
      if (c.method === "POST" && c.url === "/role-grant-requests/q1/reject") {
        rejected = c.body;
        return [204];
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" />);
    const sheet = await review(user);
    await user.click(within(sheet).getByRole("button", { name: "Reject" }));
    const dialog = screen.getByRole("dialog", { name: "Reject this request?" });
    await user.click(within(dialog).getByRole("button", { name: "Reject request" }));
    expect(within(dialog).getByText("Enter a reason.")).toBeTruthy();
    expect(rejected).toBeUndefined();
    await user.type(within(dialog).getByLabelText("Reason (required)"), "Not needed for this job");
    expect(within(dialog).getByText("23 / 500")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Reject request" }));
    expect(rejected).toEqual({ reason: "Not needed for this job" });
    expect((await screen.findByRole("status", { name: "Request rejected" })).textContent).toMatch(/Rejected/);
  });

  it("lets the requester cancel, never approve", async () => {
    let cancelled = false;
    const { api } = server([req({ mayDecide: false, mayCancel: true, viewerRole: "requester" })], (c) => {
      if (c.method === "POST" && c.url === "/role-grant-requests/q1/cancel") {
        cancelled = true;
        return [204];
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" />);
    const sheet = await review(user);
    expect(within(sheet).getByText("You requested this, so you can't approve it. You can cancel it.")).toBeTruthy();
    expect(within(sheet).queryByRole("button", { name: "Approve" })).toBeNull();
    await user.click(within(sheet).getByRole("button", { name: "Cancel request" }));
    await waitFor(() => expect(cancelled).toBe(true));
  });

  it("tells the person concerned that others decide", async () => {
    const { api } = server([req({ mayDecide: false, viewerRole: "target" })]);
    const user = userEvent.setup();
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" />);
    const sheet = await review(user);
    expect(within(sheet).getByText("Requests about your own access are decided by other administrators.")).toBeTruthy();
    expect(within(sheet).queryByRole("button", { name: /Approve|Reject|Cancel request/ })).toBeNull();
  });

  it("explains why another administrator may not decide", async () => {
    const { api } = server([req({ mayDecide: false, viewerRole: "other" })]);
    const user = userEvent.setup();
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" />);
    const sheet = await review(user);
    expect(within(sheet).getByText("You can't approve security requests")).toBeTruthy();
    expect(within(sheet).getByText(/all-branch access, signed in with two-step verification/)).toBeTruthy();
  });

  it("names the cause of an invalidated request", async () => {
    const { api } = server([req({ status: "invalidated", mayDecide: false, roleVersionNow: 5, invalidationCause: "role_changed" })]);
    const user = userEvent.setup();
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" initialStatus="all" />);
    const sheet = await review(user);
    expect(within(sheet).getByText("Request invalidated")).toBeTruthy();
    expect(within(sheet).getByText("HR changed from version 4 to version 5 after this request. Ask for a new request if it's still needed.")).toBeTruthy();
  });

  // Z-08 (D-07 (8)): the person's sign-in changed after the request.
  it("names an account change as the cause of an invalidated request", async () => {
    const { api } = server([req({ status: "invalidated", mayDecide: false, invalidationCause: "account_changed" })]);
    const user = userEvent.setup();
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" initialStatus="all" />);
    const sheet = await review(user);
    expect(
      within(sheet).getByText(
        "Chitra C's sign-in details (status, email, authenticator or Google sign-in) changed after this request. Ask for a new request if it's still needed.",
      ),
    ).toBeTruthy();
  });

  it("says when someone else decided first, and when the server refuses", async () => {
    let n = 0;
    const { api } = server([req()], (c) => {
      if (c.method === "POST" && c.url === "/role-grant-requests/q1/approve") {
        n++;
        return n === 1 ? [409, { status: 409, code: "already_decided" }] : [403, { status: 403, code: "approver_ineligible" }];
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" />);
    const sheet = await review(user);
    await user.click(within(sheet).getByRole("button", { name: "Approve" }));
    expect((await within(sheet).findByRole("alert")).textContent).toMatch(/This request was already decided. Refresh to see the outcome. Nothing was changed./);
    await user.click(within(sheet).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(within(sheet).getByRole("alert").textContent).toMatch(/You can't decide this request/));
  });
});

// IMP-217 (KL-75): account-action requests (re-enabling a protected account) beside role grants.
const action = (over: Req = {}) => ({
  id: "a1",
  action: "reactivate",
  target: { userId: "u-karthik", displayName: "Karthik Raman", email: "karthik@acube.example" },
  requestedBy: { userId: "u-asha", displayName: "Asha A" },
  requestedAt: "2026-12-08T04:42:00Z",
  status: "pending",
  decidedBy: null,
  decidedAt: null,
  decisionReason: null,
  invalidationCause: null,
  targetState: "c3RhdGU=",
  mayDecide: true,
  mayCancel: false,
  viewerRole: "other",
  newEmail: null,
  ...over,
});

function both(grants: Req[], actions: Req[] | ((c: Call) => Req[]), on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/role-grant-requests") return [200, { data: grants }];
    if (c.method === "GET" && c.url === "/account-action-requests") return [200, { data: typeof actions === "function" ? actions(c) : actions }];
    return [500];
  });
}

describe("SecurityRequestsPanel: account actions", () => {
  it("lists account actions with role grants, newest first", async () => {
    const { api } = both([req()], [action()]);
    const { container } = render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" actions />);
    const table = await screen.findByRole("table", { name: "Security requests" });
    await within(table).findByText("Re-enable sign-in");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[1]!.textContent)).toEqual(["Karthik Raman", "Chitra C"]);
    expect(within(rows[0]!).getByText("Account action · second approval")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("approves bound to the target state shown, and says what happened", async () => {
    let decided = false;
    const { api, calls } = both([], () => (decided ? [] : [action()]), (c) => {
      if (c.method === "POST" && c.url === "/account-action-requests/a1/approve") {
        decided = true;
        return [204];
      }
      return undefined;
    });
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" grants={false} actions />);
    await userEvent.click(await screen.findByRole("button", { name: "Review Re-enable sign-in for Karthik Raman" }));
    const sheet = await screen.findByRole("dialog", { name: "Re-enable sign-in for Karthik Raman" });
    expect(within(sheet).getByText("Approval is bound to Karthik Raman's access as it was when asked")).toBeTruthy();
    await userEvent.click(within(sheet).getByRole("button", { name: "Approve" }));
    expect((await screen.findByRole("status", { name: "Request approved" })).textContent).toContain("Approved. Karthik Raman can sign in again.");
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ targetState: "c3RhdGU=" });
    expect(calls.some((c) => c.url === "/role-grant-requests")).toBe(false);
  });

  // Z-05 (D-03): an email recovery shows the address asked for; approving tells both addresses.
  it("shows the new sign-in email an email recovery asks for", async () => {
    const { api } = both([], [action({ action: "change_email", newEmail: "karthik.r@acube.example" })]);
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" grants={false} actions />);
    await userEvent.click(await screen.findByRole("button", { name: "Review Change the sign-in email for Karthik Raman" }));
    const sheet = await screen.findByRole("dialog", { name: "Change the sign-in email for Karthik Raman" });
    expect(within(sheet).getByText("New sign-in email")).toBeTruthy();
    expect(within(sheet).getByText("karthik.r@acube.example")).toBeTruthy();
    expect(within(sheet).getByText(/signed out everywhere and emailed/)).toBeTruthy();
  });

  it("explains a stale state and an invalidated request in account terms", async () => {
    const { api } = both([], [action()], (c) => (c.method === "POST" ? [412, { status: 412 }] : undefined));
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" grants={false} actions />);
    await userEvent.click(await screen.findByRole("button", { name: "Review Re-enable sign-in for Karthik Raman" }));
    const sheet = await screen.findByRole("dialog", { name: "Re-enable sign-in for Karthik Raman" });
    await userEvent.click(within(sheet).getByRole("button", { name: "Approve" }));
    expect((await within(sheet).findByRole("alert")).textContent).toBe("Karthik Raman's access changed since this list loaded. Refresh and review the request again.");
  });

  // Z-08 (D-07 (9)): a containment waits while a security check is in progress for the person.
  it("names a security check in progress when a containment can't be approved yet", async () => {
    const { api } = both([], [action({ action: "contain_disable" })], (c) =>
      c.method === "POST" ? [409, { status: 409, code: "clearance_pending" }] : undefined,
    );
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" grants={false} actions />);
    await userEvent.click(await screen.findByRole("button", { name: "Review Disable sign-in (containment) for Karthik Raman" }));
    const sheet = await screen.findByRole("dialog", { name: "Disable sign-in (containment) for Karthik Raman" });
    await userEvent.click(within(sheet).getByRole("button", { name: "Approve" }));
    expect((await within(sheet).findByRole("alert")).textContent).toBe(
      "A security check is in progress for this account. Approve again once it ends. Nothing was changed.",
    );
  });

  it("names why an account action was invalidated", async () => {
    const { api } = both([], [action({ status: "invalidated", invalidationCause: "digest_changed", decidedAt: "2026-12-09T04:42:00Z", mayDecide: false })]);
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" grants={false} actions initialStatus="all" />);
    await userEvent.click(await screen.findByRole("button", { name: "Review Re-enable sign-in for Karthik Raman" }));
    const sheet = await screen.findByRole("dialog", { name: "Re-enable sign-in for Karthik Raman" });
    expect(within(sheet).getByText("Karthik Raman's roles or sign-in changed after this request. Ask for a new request if it's still needed.")).toBeTruthy();
  });

  it("rejects with a reason and lets the requester cancel", async () => {
    const { api, calls } = both([], [action(), action({ id: "a2", target: { userId: "u-dev", displayName: "Dev D", email: "dev@acube.example" }, mayDecide: false, mayCancel: true, viewerRole: "requester" })], (c) =>
      c.method === "POST" ? [204] : undefined,
    );
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" grants={false} actions />);
    await userEvent.click(await screen.findByRole("button", { name: "Review Re-enable sign-in for Karthik Raman" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Re-enable sign-in for Karthik Raman" })).getByRole("button", { name: "Reject" }));
    const reject = await screen.findByRole("dialog", { name: "Reject this request?" });
    expect(within(reject).getByText("Re-enable sign-in for Karthik Raman does not happen. The reason is recorded in the audit log.")).toBeTruthy();
    await userEvent.type(within(reject).getByLabelText("Reason (required)"), "Wait for the new laptop.");
    await userEvent.click(within(reject).getByRole("button", { name: "Reject request" }));
    expect((await screen.findByRole("status", { name: "Request rejected" })).textContent).toContain("Rejected. Asha A is told the reason.");
    expect(calls.find((c) => c.method === "POST")).toMatchObject({ url: "/account-action-requests/a1/reject", body: { reason: "Wait for the new laptop." } });

    await userEvent.click(await screen.findByRole("button", { name: "Review Re-enable sign-in for Dev D" }));
    const mine = await screen.findByRole("dialog", { name: "Re-enable sign-in for Dev D" });
    expect(within(mine).queryByRole("button", { name: "Approve" })).toBeNull();
    await userEvent.click(within(mine).getByRole("button", { name: "Cancel request" }));
    expect((await screen.findByRole("status", { name: "Request cancelled" })).textContent).toContain("Request cancelled. Nothing changes for Dev D.");
    expect(calls.filter((c) => c.method === "POST").at(-1)!.url).toBe("/account-action-requests/a2/cancel");
  });
});

// IMP-218 (KL-75): role-change requests beside grants and account actions.
const change = (over: Req = {}) => ({
  id: "c1",
  role: { id: "r-pm", name: "Project manager" },
  baseVersion: 3,
  versionNow: 3,
  added: [{ code: "employees.records.view", kind: "use" }],
  removed: [{ code: "holidays.view", kind: "use" }],
  triggers: ["C"],
  requestedBy: { userId: "u-asha", displayName: "Asha A" },
  requestedAt: "2026-12-09T04:42:00Z",
  status: "pending",
  decidedBy: null,
  decidedAt: null,
  decisionReason: null,
  invalidationCause: null,
  mayDecide: true,
  mayCancel: false,
  viewerRole: "other",
  holdersNow: 2,
  ...over,
});

function three(changes: Req[] | ((c: Call) => Req[]), on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/role-grant-requests") return [200, { data: [req()] }];
    if (c.method === "GET" && c.url === "/role-change-requests") return [200, { data: typeof changes === "function" ? changes(c) : changes }];
    return [500];
  });
}

describe("SecurityRequestsPanel: role changes", () => {
  it("lists role changes with what they add and remove, and approves against the base version", async () => {
    let decided = false;
    const { api, calls } = three(
      () => (decided ? [] : [change()]),
      (c) => {
        if (c.method === "POST" && c.url === "/role-change-requests/c1/approve") {
          decided = true;
          return [204];
        }
        return undefined;
      },
    );
    const { container } = render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" changes />);
    const table = await screen.findByRole("table", { name: "Security requests" });
    await within(table).findByText("Change Project manager");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[1]!.textContent)).toEqual(["Everyone with Project manager", "Chitra C"]);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(within(table).getByRole("button", { name: "Review Change Project manager" }));
    const sheet = await screen.findByRole("dialog", { name: "Change Project manager" });
    expect(within(sheet).getByText("Use of employees.records.view")).toBeTruthy();
    expect(within(sheet).getByText("Use of holidays.view")).toBeTruthy();
    expect(within(sheet).getByText("Approval binds role version 3")).toBeTruthy();
    // Z-08 (D-07 (3)): how many people the change reaches, counted now.
    expect(within(sheet).getByText("People with this role now")).toBeTruthy();
    expect(within(sheet).getByText("2 people")).toBeTruthy();
    await userEvent.click(within(sheet).getByRole("button", { name: "Approve" }));
    expect((await screen.findByRole("status", { name: "Request approved" })).textContent).toContain("Approved. Project manager has the new permissions.");
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ roleVersion: 3 });
  });

  it("tells a holder of the role that others decide, and names an invalidation", async () => {
    const { api } = three([
      change({ mayDecide: false, viewerRole: "holder" }),
      change({ id: "c2", status: "invalidated", invalidationCause: "other_request_approved", decidedAt: "2026-12-10T04:42:00Z", mayDecide: false, requestedAt: "2026-12-08T04:42:00Z" }),
    ]);
    render(<SecurityRequestsPanel api={api} timeZone="Asia/Kolkata" changes initialStatus="all" />);
    const reviews = await screen.findAllByRole("button", { name: "Review Change Project manager" });
    await userEvent.click(reviews[0]!);
    let sheet = await screen.findByRole("dialog", { name: "Change Project manager" });
    expect(within(sheet).getByText("You hold this role, so other administrators decide changes to it.")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(reviews[1]!);
    sheet = await screen.findByRole("dialog", { name: "Change Project manager" });
    expect(within(sheet).getByText("Another change to Project manager was approved first. Ask for a new request if it's still needed.")).toBeTruthy();
  });
});
