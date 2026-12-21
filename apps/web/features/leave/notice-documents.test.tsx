// Z-30a1 (KL-91 part; owner decision D-20 (2), (3)): a leave type's notice and document rule, and the
// approver sees a request made at short notice or needing a certificate flagged (never refused).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ApprovalsInbox } from "./approvals";
import { leaveFlags } from "./leave-client";
import { LeavePolicy } from "./leave-policy";

const SL = { id: "t3", code: "SL", name: "Sick leave", paid: true };
const req = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" },
  leaveType: SL,
  startDate: "2026-12-21",
  endDate: "2026-12-23",
  startHalf: "full",
  endHalf: "full",
  days: "3",
  reason: "Fever",
  status: "pending",
  approvalRequestId: "ap1",
  decisionComment: null,
  createdAt: "2026-12-20T10:00:00Z",
  version: '"1"',
  shortNotice: false,
  certificateMissing: false,
  ...over,
});
const approval = (id: string, subject: string) => ({
  id,
  requestType: "leave.request",
  subjectId: subject,
  requestedBy: { id: "u1", displayName: "Asha A" },
  status: "pending",
  submittedAt: "2026-12-20T10:00:00Z",
  decidedAt: null,
  steps: [{ id: `s-${id}`, stepNumber: 1, approver: { id: "u2", displayName: "Priya" }, status: "pending", decidedAt: null, decidedBy: null, comment: null }],
});

describe("leave notice and documents", () => {
  it("names a request's flags", () => {
    expect(leaveFlags({ shortNotice: true, certificateMissing: true })).toEqual(["Short notice", "Certificate missing"]);
    expect(leaveFlags({ shortNotice: false, certificateMissing: false })).toEqual([]);
  });

  it("shows the approver a request at short notice and without its certificate", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, { data: [approval("a1", "r1"), approval("a2", "r2")], page: { limit: 25, nextCursor: null } }];
      if (c.url === "/leave/requests/r1") return [200, req("r1", { shortNotice: true, certificateMissing: true })];
      if (c.url === "/leave/requests/r2") return [200, req("r2")];
      return [500];
    });
    const { container } = render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    const list = await screen.findByRole("list", { name: "Waiting for your decision" });
    await within(list).findAllByText(/Fever/);
    const items = within(list).getAllByRole("listitem");
    expect(within(items[0]!).getByText("Short notice")).toBeTruthy();
    expect(within(items[0]!).getByText("Certificate missing")).toBeTruthy();
    expect(within(items[1]!).queryByText("Short notice")).toBeNull();
    expect(within(items[1]!).queryByText("Certificate missing")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("sets a type's notice and the days beyond which it needs a document", async () => {
    const t = { ...SL, kind: "regular", accrual: "yearly_upfront", annualDays: "12", accrualPerMonth: null, carryForwardCap: null, lapseAtYearEnd: true, encashOnExit: false, status: "active", version: '"1"', noticeDays: 0, documentAfterDays: "2" };
    let types = [t];
    const { api, calls } = routedApi((c) => {
      if (c.url === "/leave-types/t3" && c.method === "PATCH") {
        types = [{ ...t, ...(c.body as object), version: '"2"' }];
        return [200, types[0]];
      }
      if (c.url === "/leave-types") return [200, { data: types }];
      if (c.url === "/leave/settings") return [200, { weeklyOffDays: [6, 7], version: '"1"' }];
      if (c.url === "/leave/requests") return [200, { data: [], page: { limit: 25, nextCursor: null } }];
      return [500];
    });
    const user = userEvent.setup();
    render(<LeavePolicy api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Leave types" });
    expect(table.textContent).toContain("Certificate needed beyond 2 days");
    await user.click(within(table).getByRole("button", { name: "Edit Sick leave" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Sick leave" });
    const notice = within(dialog).getByLabelText("Notice needed (days)");
    await user.clear(notice);
    await user.type(notice, "1");
    const doc = within(dialog).getByLabelText("Certificate needed beyond (days)");
    await user.clear(doc);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.body).toMatchObject({ noticeDays: 1, documentAfterDays: null });
    expect((await screen.findByRole("table", { name: "Leave types" })).textContent).toContain("1 day's notice");
  });

  // Z-31a (D-21): an HR second step on a leave type, optionally only above a number of days.
  it("sets HR's second step on a type, only above a number of days", async () => {
    const t = { ...SL, kind: "regular", accrual: "yearly_upfront", annualDays: "12", accrualPerMonth: null, carryForwardCap: null, lapseAtYearEnd: true, encashOnExit: false, status: "active", version: '"1"', noticeDays: 0, documentAfterDays: null, hrStep: false, hrStepAboveDays: null };
    let types = [t];
    const { api, calls } = routedApi((c) => {
      if (c.url === "/leave-types/t3" && c.method === "PATCH") {
        types = [{ ...t, ...(c.body as object), version: '"2"' }];
        return [200, types[0]];
      }
      if (c.url === "/leave-types") return [200, { data: types }];
      if (c.url === "/leave/settings") return [200, { weeklyOffDays: [6, 7], version: '"1"' }];
      if (c.url === "/leave/requests") return [200, { data: [], page: { limit: 25, nextCursor: null } }];
      return [500];
    });
    const user = userEvent.setup();
    render(<LeavePolicy api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Leave types" });
    await user.click(within(table).getByRole("button", { name: "Edit Sick leave" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Sick leave" });
    const step = within(dialog).getByLabelText("HR's second step");
    expect((step as HTMLSelectElement).value).toBe("off");
    expect(within(dialog).queryByLabelText("Second step above (days)")).toBeNull();
    await user.selectOptions(step, "above");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Enter the days above which HR decides too.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Second step above (days)"), "3");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(calls.find((c) => c.method === "PATCH")!.body).toMatchObject({ hrStep: true, hrStepAboveDays: "3" });
    expect((await screen.findByRole("table", { name: "Leave types" })).textContent).toContain("HR's second step above 3 days");
  });
});
