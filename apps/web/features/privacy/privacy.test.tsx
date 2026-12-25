// Data retention and erasure (IMP-186 on the IMP-185 API; owner decision 2026-12-16 F7; BR-DATA-001):
// the retention periods, off by default, with their legal basis and source and the statutory records
// kept; the erasure request with its preview, the second person's approval and the asker's cancel,
// against the fake API. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ErasurePage } from "./erasure";
import { RetentionSettingsPage } from "./retention-settings";
import { monthsError, noteError, periodLabel, reasonError, runCounts } from "./privacy-client";

const SOURCE = "Owner decision 2026-12-16 (F7): off by default; provisional, legal adviser to confirm";
const setting = (key: string, title: string, months: number | null = null) => ({
  key,
  kind: "setting",
  title,
  covers: `${title}: fictional description.`,
  countsFrom: "The day worked",
  legalBasis: "No period is set by the owner; the legal adviser to confirm (BR-DATA-001).",
  source: SOURCE,
  months,
});
const SETTINGS = {
  categories: [
    setting("attendance", "Attendance"),
    setting("leave", "Leave requests"),
    setting("timesheets", "Timesheets", 36),
    setting("helpdesk", "Help desk tickets"),
    setting("notifications", "Notifications"),
    setting("documents", "Former employees' documents"),
    setting("former_employee_details", "Former employees' contact details"),
    { key: "payroll", kind: "kept", title: "Payroll and wage records", covers: "Payslips.", countsFrom: null, legalBasis: "Statutory: the CA to confirm.", source: SOURCE, months: null },
    { key: "aadhaar", kind: "fixed", title: "Aadhaar last 4 digits and card", covers: "The last 4 digits.", countsFrom: null, legalBasis: "A year after exit; the legal adviser to confirm.", source: SOURCE, months: null },
  ],
  safetyDelayDays: 7,
  source: "Owner decision 2026-12-16 (F7, amending item 18): keep indefinitely",
  version: '"100"',
  runs: [{ runOn: "2026-12-17", lastRanAt: "2026-12-17T00:30:00Z", complete: true, counts: { aadhaar: 1, timesheets: 0 } }],
  objectsWaiting: 2,
  objectsStuck: 0,
  // Z-42 (D-19): the settings carry the terms' confirmation; awaiting the adviser, editable by the
  // settings holder (added when the contract made it required; the tests below are unchanged).
  terms: {
    termsSha: "a".repeat(64),
    erasureDocumentTypes: ["pan_card"],
    erasableDocumentTypes: ["pan_card", "passport"],
    confirmedBy: null,
    confirmedAt: null,
    canEdit: false,
    canConfirm: false,
  },
};
const LOCK = { area: "retention", lock: { reason: "Legal adviser reviewing", lockedBy: "Arun Admin", lockedAt: "2026-12-17T08:00:00Z" } };

function retentionApi(route: (c: Call) => Reply | undefined, locked = false) {
  return routedApi((c) => {
    const r = route(c);
    if (r) return r;
    if (c.url === "/policy-settings") return [200, { data: locked ? [LOCK] : [] }];
    if (c.url === "/retention-settings" && c.method === "GET") return [200, SETTINGS, { etag: '"100"' }];
    return [500];
  });
}

describe("the retention rules", () => {
  it("checks periods, reasons and notes as the API does", () => {
    expect(monthsError("0")).toBe("Choose 1 to 1200 months.");
    expect(monthsError("1201")).toBe("Choose 1 to 1200 months.");
    expect(monthsError("36")).toBeUndefined();
    expect(periodLabel(null)).toBe("Keep indefinitely");
    expect(periodLabel(36)).toBe("3 years");
    expect(periodLabel(18)).toBe("18 months");
    expect(reasonError("Asked")).toBe("Write why, in at least 10 characters.");
    expect(reasonError("Asked in writing.")).toBeUndefined();
    expect(noteError("", false)).toBeUndefined();
    expect(noteError("", true)).toBe("Write why the request is rejected.");
    expect(runCounts({ aadhaar: 1, leave: 0 }, {})).toBe("Aadhaar 1");
    expect(runCounts({ leave: 0 }, {})).toBe("Nothing removed");
  });
});

describe("RetentionSettingsPage", () => {
  it("shows every category with its basis and source, and saves the periods with If-Match", async () => {
    const { api, calls } = retentionApi((c) => {
      if (c.url === "/retention-settings" && c.method === "PUT") return [200, { ...SETTINGS, version: '"101"' }, { etag: '"101"' }];
      return undefined;
    });
    const user = userEvent.setup();
    const { container } = render(<RetentionSettingsPage api={api} canManage />);
    expect(await screen.findByText(/nothing here claims compliance with the DPDP Act/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Statutory records: no erase option" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Fixed rule: Aadhaar last 4 digits and card" })).toBeTruthy();
    expect(screen.getAllByText(/legal adviser to confirm/).length).toBeGreaterThan(0);
    expect(screen.getByText("Aadhaar last 4 digits and card 1")).toBeTruthy();
    expect(screen.getByText(/2 deleted files wait/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(screen.getByRole("group", { name: "Attendance: how long it is kept" })).getByRole("checkbox"));
    const months = screen.getByLabelText("Attendance: months kept");
    await user.clear(months);
    await user.type(months, "0");
    await user.click(screen.getByRole("button", { name: "Save retention periods" }));
    expect(screen.getByText("Choose 1 to 1200 months.")).toBeTruthy();
    await user.clear(months);
    await user.type(months, "84");
    await user.click(screen.getByRole("button", { name: "Save retention periods" }));
    expect((await screen.findByRole("status", { name: "Retention periods saved" })).textContent).toContain("Saved as a new version. It applies after 7 days.");
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.headers.get("If-Match")).toBe('"100"');
    expect(put.body).toEqual({ attendance: 84, leave: null, timesheets: 36, helpdesk: null, notifications: null, documents: null, formerEmployeeDetails: null });
  });

  it("is read-only for a viewer and under a lock", async () => {
    render(<RetentionSettingsPage api={retentionApi(() => undefined, true).api} canManage />);
    expect(await screen.findByText(/read-only until an org admin unlocks them/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save retention periods" })).toBeNull();
    expect((within(screen.getByRole("group", { name: "Timesheets: how long it is kept" })).getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
  });
});

const lata = { id: "p1", employeeCode: "ATS-000302", name: "Lata L", exitDate: "2026-10-18" };
const items = [
  { key: "contact_details", action: "erase", title: "Contact details", count: 6, reason: "Personal email and addresses." },
  { key: "personal_documents", action: "erase", title: "Personal documents", count: 1, reason: "PAN card and passport." },
  { key: "payroll", action: "keep", title: "Payroll and wage records", count: 14, reason: "Statutory: kept with no erase option." },
];
const request = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  employee: lata,
  reason: "Asked by the former employee in writing.",
  status: "pending",
  requestedBy: "Hema HR",
  requestedAt: "2026-12-17T09:00:00Z",
  mine: false,
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  preview: items,
  result: null,
  version: '"1"',
  ...over,
});

describe("ErasurePage", () => {
  it("previews what goes and what stays, and asks with a reason and the confirmation", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/hr/erasure-requests" && c.method === "GET") return [200, { data: [], formerEmployees: [lata] }];
      if (c.url === "/hr/erasure/employees/p1/preview") return [200, { employee: lata, erasable: true, items }];
      if (c.url === "/hr/erasure-requests" && c.method === "POST") return [201, request({ mine: true })];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<ErasurePage api={api} />);
    expect(await screen.findByText("No erasure requests")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "New erasure request" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Ask for approval" }));
    expect(within(dialog).getByText("Choose the former employee.")).toBeTruthy();
    await user.selectOptions(within(dialog).getByLabelText("Former employee"), "p1");
    expect(await within(dialog).findByText("Payroll and wage records")).toBeTruthy();
    expect(within(dialog).getByText("Statutory: kept with no erase option.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Reason"), "Asked by the former employee in writing.");
    await user.click(within(dialog).getByRole("button", { name: "Ask for approval" }));
    expect(within(dialog).getByText("Confirm that you understand the erasure cannot be undone.")).toBeTruthy();
    expect(await axeViolations(dialog)).toEqual([]);
    await user.click(within(dialog).getByRole("checkbox"));
    await user.click(within(dialog).getByRole("button", { name: "Ask for approval" }));
    expect((await screen.findByRole("status", { name: "Erasure requested" })).textContent).toContain("Asked. Another HR person approves or rejects the request.");
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ employeeId: "p1", reason: "Asked by the former employee in writing." });
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
  });

  // Z-42b (KL-174): the list carries the latest 1,000 former employees; anyone older is found by
  // searching the server, and the match can then be chosen.
  it("finds a former employee beyond the list by code or name", async () => {
    const old = { id: "p9", employeeCode: "ATS-000009", name: "Ravi R", exitDate: "2019-03-31" };
    const { api, calls } = routedApi((c) => {
      if (c.url === "/hr/erasure-requests" && c.method === "GET") return [200, { data: [], formerEmployees: [lata] }];
      if (c.url === "/hr/erasure/former-employees") return [200, { data: [old] }];
      if (c.url === "/hr/erasure/employees/p9/preview") return [200, { employee: old, erasable: true, items }];
      return [500];
    });
    const user = userEvent.setup();
    render(<ErasurePage api={api} />);
    await user.click(await screen.findByRole("button", { name: "New erasure request" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Find someone not listed"), "r");
    await user.click(within(dialog).getByRole("button", { name: "Find" }));
    expect(within(dialog).getByText("Type at least 2 characters.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Find someone not listed"), "avi");
    await user.click(within(dialog).getByRole("button", { name: "Find" }));
    expect(await within(dialog).findByText("1 match. Choose them below.")).toBeTruthy();
    expect(calls.some((c) => c.url === "/hr/erasure/former-employees" && c.search === "?q=ravi")).toBe(true);
    await user.selectOptions(within(dialog).getByLabelText("Former employee"), "p9");
    expect(await within(dialog).findByText("Payroll and wage records")).toBeTruthy();
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it("lets another HR person approve with If-Match, and the asker only cancel", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/hr/erasure-requests" && c.method === "GET") return [200, { data: [request(), request({ id: "r2", mine: true })], formerEmployees: [lata] }];
      if (c.url === "/hr/erasure-requests/r1/approve") return [200, request({ status: "approved", result: items.slice(0, 2), version: '"2"' })];
      if (c.url === "/hr/erasure-requests/r2/cancel") return [200, request({ id: "r2", status: "cancelled", mine: true })];
      return [500];
    });
    const user = userEvent.setup();
    render(<ErasurePage api={api} />);
    const cards = await screen.findAllByRole("listitem");
    expect(within(cards[1]!).queryByRole("button", { name: "Approve and erase" })).toBeNull();
    expect(within(cards[1]!).getByText("Another HR person approves or rejects your request.")).toBeTruthy();
    await user.click(within(cards[0]!).getByRole("button", { name: "Approve and erase" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/This cannot be undone/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Erase now" }));
    expect((await screen.findByRole("status", { name: "Data erased" })).textContent).toContain("Erased. The audit log records what was erased, as counts only.");
    const approve = calls.find((c) => c.url.endsWith("/approve"))!;
    expect(approve.headers.get("If-Match")).toBe('"1"');
    expect(approve.body).toEqual({ confirm: true, note: null });
    // The list of requests by name: the toast region is a list too.
    const list = screen.getByRole("list", { name: "Erasure requests" });
    await user.click(within(within(list).getAllByRole("listitem")[1]!).getByRole("button", { name: "Cancel request" }));
    expect((await screen.findByRole("status", { name: "Request cancelled" })).textContent).toContain("The request is cancelled. Nothing was erased.");
  });

  it("shows the refusal when the request was decided meanwhile", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/hr/erasure-requests" && c.method === "GET") return [200, { data: [request()], formerEmployees: [lata] }];
      if (c.url === "/hr/erasure-requests/r1/reject") return [409, { type: "about:blank", title: "Conflict", status: 409, code: "not_pending" }];
      return [500];
    });
    const user = userEvent.setup();
    render(<ErasurePage api={api} />);
    await user.click(await screen.findByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(within(dialog).getByText("Write why the request is rejected.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Why not"), "Payroll queries are open.");
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(await within(dialog).findByText("This request is already decided.")).toBeTruthy();
  });
});
