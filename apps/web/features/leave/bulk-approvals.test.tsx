// Z-31b (KL-92 part; owner decision D-21): bulk approve or reject in the inbox for leave, work from
// home, timesheets and attendance corrections, with one confirmation; a bulk rejection needs a
// reason, given to each request. Leave with a missing certificate is never selected; the server
// refuses whatever else may not go in bulk, and the page says which and why.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ApprovalsInbox } from "./approvals";

const CL = { id: "t1", code: "CL", name: "Casual leave", paid: true };
const leave = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  employee: { id: `e-${id}`, employeeCode: "ATS-000001", displayName: name },
  leaveType: CL,
  startDate: "2026-12-21",
  endDate: "2026-12-21",
  startHalf: "full",
  endHalf: "full",
  days: "1",
  reason: "Trip",
  status: "pending",
  approvalRequestId: `a-${id}`,
  decisionComment: null,
  createdAt: "2026-12-10T10:00:00Z",
  version: '"1"',
  shortNotice: false,
  certificateMissing: false,
  documents: [],
  ...over,
});
const approval = (id: string, subject: string, name: string, type = "leave.request") => ({
  id,
  requestType: type,
  subjectId: subject,
  requestedBy: { id: `u-${id}`, displayName: name },
  status: "pending",
  submittedAt: "2026-12-10T10:00:00Z",
  decidedAt: null,
  steps: [{ id: `s-${id}`, stepNumber: 1, approver: { id: "me", displayName: "Me" }, status: "pending", decidedAt: null, decidedBy: null, comment: null }],
});
const page = (data: unknown[]) => ({ data, page: { limit: 50, nextCursor: null } });

function inboxApi(result: (body: { decision: string; items: { requestId: string; stepId: string }[] }) => unknown[]) {
  let decided: string[] = [];
  const leaves: Record<string, ReturnType<typeof leave>> = {
    r1: leave("r1", "Asha A"),
    r2: leave("r2", "Bala B"),
    r3: leave("r3", "Chitra C", { certificateMissing: true }),
  };
  return routedApi((c) => {
    if (c.url === "/approvals/inbox")
      return [200, page([approval("a1", "r1", "Asha A"), approval("a2", "r2", "Bala B"), approval("a3", "r3", "Chitra C")].filter((a) => !decided.includes(a.id)))];
    if (c.url.startsWith("/leave/requests/")) return [200, leaves[c.url.split("/").pop()!]];
    if (c.url === "/approvals/bulk-decision") {
      const b = c.body as { decision: string; items: { requestId: string; stepId: string }[] };
      const data = result(b);
      decided = [...decided, ...(data as { requestId: string; outcome: string }[]).filter((d) => d.outcome === "decided").map((d) => d.requestId)];
      return [200, { data }];
    }
    return [500];
  });
}

describe("bulk decisions in the inbox", () => {
  it("approves the selected requests with one confirmation, never one with a missing certificate", async () => {
    const { api, calls } = inboxApi((b) => b.items.map((i) => ({ ...i, outcome: "decided", code: null, message: null })));
    const user = userEvent.setup();
    const { container } = render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    const list = await screen.findByRole("list", { name: "Waiting for your decision" });
    const items = within(list).getAllByRole("listitem");
    expect((screen.getByRole("button", { name: "Select requests to approve" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(items[2]!).queryByRole("checkbox")).toBeNull();
    expect(screen.getByText(/missing certificate is decided on its own/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("checkbox", { name: "Select all" }));
    expect((within(items[0]!).getByRole("checkbox", { name: /Select Asha A's casual leave/ }) as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole("button", { name: "Approve 2 selected" }));
    const dialog = await screen.findByRole("dialog", { name: "Approve 2 requests" });
    expect(within(dialog).getByText(/Asha A's casual leave/)).toBeTruthy();
    expect(within(dialog).getByText(/Bala B's casual leave/)).toBeTruthy();
    expect(calls.some((c) => c.url === "/approvals/bulk-decision")).toBe(false);
    await user.click(within(dialog).getByRole("button", { name: "Approve 2" }));
    expect((await screen.findByRole("status", { name: "Requests approved" })).textContent).toContain("Approved 2 requests.");
    expect(calls.find((c) => c.url === "/approvals/bulk-decision")?.body).toEqual({
      decision: "approve",
      items: [
        { requestId: "a1", stepId: "s-a1" },
        { requestId: "a2", stepId: "s-a2" },
      ],
    });
    expect(within(await screen.findByRole("list", { name: "Waiting for your decision" })).getAllByRole("listitem")).toHaveLength(1);
  });

  it("rejects the selected with one reason, and says which were not decided and why", async () => {
    const { api, calls } = inboxApi((b) =>
      b.items.map((i) =>
        i.requestId === "a2"
          ? { ...i, outcome: "refused", code: "already_decided", message: "This step has already been decided or the request was withdrawn" }
          : { ...i, outcome: "decided", code: null, message: null },
      ),
    );
    const user = userEvent.setup();
    render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    const list = await screen.findByRole("list", { name: "Waiting for your decision" });
    const items = within(list).getAllByRole("listitem");
    await user.click(within(items[0]!).getByRole("checkbox"));
    await user.click(within(items[1]!).getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Reject 2 selected" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject 2 requests" });
    await user.click(within(dialog).getByRole("button", { name: "Reject 2" }));
    expect(within(dialog).getByText("Say why, so they can plan around it.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Reason, given to each"), "Release week");
    await user.click(within(dialog).getByRole("button", { name: "Reject 2" }));
    expect((await screen.findByRole("status", { name: "Requests rejected" })).textContent).toContain("Rejected 1 request.");
    expect((await screen.findByRole("alert")).textContent).toMatch(/Bala B.s casual leave for Mon 21 Dec: This step has already been decided/);
    expect(calls.find((c) => c.url === "/approvals/bulk-decision")?.body).toMatchObject({ decision: "reject", comment: "Release week" });
  });

  it("offers no bulk decision where requests are decided one at a time", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, page([approval("b1", "x1", "Asha A", "employee.bank_change")])];
      if (c.url.startsWith("/employees/")) return [500];
      return [500];
    });
    const user = userEvent.setup();
    render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    // The leave tab is empty: no toolbar. (The inbox opens on the first tab with something waiting.)
    await user.click(await screen.findByRole("button", { name: /^Leave/ }));
    expect(await screen.findByText("Nothing waiting for you")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Select all" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /Bank changes/ }));
    await screen.findByRole("list", { name: "Waiting for your decision" });
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Select requests to approve" })).toBeNull();
  });
});
