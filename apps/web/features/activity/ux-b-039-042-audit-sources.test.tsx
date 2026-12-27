// UX-B-039 to UX-B-042 (Audit.dc.html L2296-2335; owner decisions D-79, D-80 (4); migration
// 00273): the log's Result and IP address columns, its "Sensitive data" category and "Sensitive
// views" figure, and the event sheet's Changes, Source and Related tabs.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AuditLog } from "./audit-log";

const page = (data: unknown[]) => ({ data, page: { limit: 50, nextCursor: null } });
const event = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  occurredAt: "2026-12-08T04:42:04Z",
  actor: { type: "user", user: { id: "u1", displayName: "Divya Natarajan" } },
  action: "employee.updated",
  entityType: "employee",
  entityId: "00000000-0000-7000-8000-0000000000a5",
  requestId: "req_7Hk2p9",
  details: { fields: ["firstName"] },
  result: "success",
  ip: "203.0.113.10",
  client: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
  sensitive: null,
  changes: null,
  ...over,
});
const settings = event("s1", {
  action: "helpdesk.settings_updated",
  entityType: "helpdesk_settings",
  entityId: null,
  details: {},
  changes: [
    { field: "due_soon_percent", before: 80, after: 70 },
    { field: "reopen_days", before: 5, after: 9 },
  ],
});
const aadhaar = event("v1", { action: "employee.aadhaar_viewed", sensitive: "aadhaar", details: {} });
const failed = event("f1", { action: "auth.sign_in_failed", entityType: "user", actor: { type: "unauthenticated" }, result: "failure", ip: null, client: null, details: {} });
const lists = (calls: Call[]) => calls.filter((c) => c.url === "/audit-events").map((c) => new URLSearchParams(c.search));

describe("Audit log sources (UX-B-039 to UX-B-042)", () => {
  it("lists each event's result and address, as the design's columns (UX-B-041)", async () => {
    const { api } = routedApi((c) => (c.url === "/audit-events" ? [200, page([event("a1"), failed])] : [404]));
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    const table = await screen.findByRole("table", { name: "Audit events" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Time", "Actor", "Action", "Module", "Result", "IP address", "Details"]);
    const [, ok, bad] = within(table).getAllByRole("row");
    expect(within(ok!).getByText("Success")).toBeTruthy();
    expect(within(ok!).getByText("203.0.113.10")).toBeTruthy();
    expect(within(bad!).getByText("Failed")).toBeTruthy();
    // An attempt before sign-in has no person behind it, and is not the database's.
    expect(within(bad!).getByText("Not signed in")).toBeTruthy();
    expect(within(bad!).getByText("Sign-in attempt")).toBeTruthy();
    expect(within(bad!).getByText("—")).toBeTruthy();
  });

  it("offers Sensitive data as a category, listing only the marked reads (UX-B-040)", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/audit-events" ? [200, page(new URLSearchParams(c.search).get("sensitive") ? [aadhaar] : [event("a1"), aadhaar])] : [404]));
    const user = userEvent.setup();
    const { container } = render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    await screen.findByRole("table", { name: "Audit events" });
    const segment = screen.getByRole("group", { name: "Category" });
    expect(within(segment).getAllByRole("button").map((b) => b.textContent)).toEqual(["All", "Sensitive data", "Approvals", "Settings", "Sign-in and security"]);
    await user.click(within(segment).getByRole("button", { name: "Sensitive data" }));
    await waitFor(() => expect(lists(calls).at(-1)!.get("sensitive")).toBe("true"));
    expect(lists(calls).at(-1)!.get("actionPrefix")).toBeNull();
    expect(screen.getByText("Reads of someone else's bank details, PAN, Aadhaar, salary, payslips or documents.")).toBeTruthy();
    const table = await screen.findByRole("table", { name: "Audit events" });
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(2));
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(segment).getByRole("button", { name: "Approvals" }));
    await waitFor(() => expect(lists(calls).at(-1)!.get("actionPrefix")).toBe("approval"));
    expect(lists(calls).at(-1)!.get("sensitive")).toBeNull();
  });

  it("counts today's sensitive views among the key figures (UX-B-039)", async () => {
    const { api } = routedApi((c) =>
      c.url === "/audit-events/summary" ? [200, { date: "2026-12-08", eventsToday: 412, failedSignInsToday: 3, sensitiveViewsToday: 6 }] : c.url === "/audit-events" ? [200, page([event("a1")])] : [404],
    );
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    const figures = await screen.findByRole("region", { name: "Key figures" });
    await waitFor(() => expect(within(within(figures).getByRole("group", { name: "Sensitive views" })).getByText("6")).toBeTruthy());
    expect(within(figures).getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual(["Events today", "Sensitive views", "Failed sign-ins today"]);
    expect(within(figures).getByText("Bank, ID, pay or documents seen by others")).toBeTruthy();
  });

  it("shows a settings change field by field, before and after (UX-B-042 Changes)", async () => {
    const { api } = routedApi((c) => (c.url === "/audit-events" ? [200, page([settings])] : [404]));
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: "View helpdesk.settings_updated" }));
    const sheet = await screen.findByRole("dialog", { name: "helpdesk.settings_updated" });
    expect(within(sheet).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Overview", "Changes2", "Source", "Related", "Raw"]);
    await user.click(within(sheet).getByRole("tab", { name: /^Changes/ }));
    const diff = within(sheet).getByRole("table", { name: "Changes" });
    expect(within(diff).getAllByRole("row").map((r) => Array.from(r.children, (c) => c.textContent))).toEqual([
      ["Field", "Before", "After"],
      ["Due soon percent", "80", "70"],
      ["Reopen days", "5", "9"],
    ]);
  });

  it("says when an event changed no settings, and shows where it came from (UX-B-042 Source)", async () => {
    const { api } = routedApi((c) => (c.url === "/audit-events" ? [200, page([failed])] : [404]));
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: "View auth.sign_in_failed" }));
    const sheet = await screen.findByRole("dialog", { name: "auth.sign_in_failed" });
    await user.click(within(sheet).getByRole("tab", { name: /^Changes/ }));
    expect(within(sheet).getByText("This event changed no company settings. The fields it touched are under Overview.")).toBeTruthy();
    await user.click(within(sheet).getByRole("tab", { name: "Source" }));
    expect(within(sheet).getByText("Not recorded: the event was not made in a signed-in session.")).toBeTruthy();
  });

  it("shows the address and the user agent of the session (UX-B-042 Source)", async () => {
    const { api } = routedApi((c) => (c.url === "/audit-events" ? [200, page([event("a1")])] : [404]));
    const user = userEvent.setup();
    const { baseElement } = render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: "View employee.updated" }));
    const sheet = await screen.findByRole("dialog", { name: "employee.updated" });
    await user.click(within(sheet).getByRole("tab", { name: "Source" }));
    const pane = within(sheet).getByRole("tabpanel");
    expect(within(pane).getByText("203.0.113.10")).toBeTruthy();
    expect(within(pane).getByText("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBeTruthy();
    expect(within(pane).getByText("req_7Hk2p9")).toBeTruthy();
    expect(await axeViolations(baseElement)).toEqual([]);
  });

  it("lists the other events on the same record, and opens one (UX-B-042 Related)", async () => {
    const related = [event("a1"), event("a0", { action: "employee.bank_accounts_viewed", sensitive: "bank" })];
    const { api, calls } = routedApi((c) => (c.url === "/audit-events" ? [200, page(new URLSearchParams(c.search).get("entityId") ? related : [event("a1")])] : [404]));
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: "View employee.updated" }));
    const sheet = await screen.findByRole("dialog", { name: "employee.updated" });
    await waitFor(() => expect(within(sheet).getByRole("tab", { name: /^Related/ }).textContent).toBe("Related1"));
    const q = lists(calls).find((s) => s.get("entityId"))!;
    expect([q.get("entityType"), q.get("entityId")]).toEqual(["employee", "00000000-0000-7000-8000-0000000000a5"]);
    await user.click(within(sheet).getByRole("tab", { name: /^Related/ }));
    await user.click(within(sheet).getByRole("button", { name: /Employee bank accounts viewed/ }));
    const other = await screen.findByRole("dialog", { name: "employee.bank_accounts_viewed" });
    expect(within(other).getByText("Sensitive data viewed: bank details. Someone else's record was read.")).toBeTruthy();
  });

  it("marks a sensitive view in the overview (D-80 (4))", async () => {
    const { api } = routedApi((c) => (c.url === "/audit-events" ? [200, page([aadhaar])] : [404]));
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: "View employee.aadhaar_viewed" }));
    const sheet = await screen.findByRole("dialog", { name: "employee.aadhaar_viewed" });
    expect(within(sheet).getByText("Sensitive data viewed: Aadhaar. Someone else's record was read.")).toBeTruthy();
  });
});
