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
    expect((await screen.findByRole("status")).textContent).toMatch(/Approved. Chitra C now has HR./);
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
    expect((await screen.findByRole("status")).textContent).toMatch(/Rejected/);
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
