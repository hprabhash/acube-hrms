// The audit log (15-03; AUD-001): the filtered, paged audit log with an event's details. The
// notification screens' tests are in features/notifications (IMP-136).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AuditLog } from "./audit-log";

const page = (data: unknown[], nextCursor: string | null = null) => ({ data, page: { limit: 25, nextCursor } });

const event = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  occurredAt: "2026-12-08T04:42:04Z",
  actor: { type: "user", user: { id: "u1", displayName: "Divya Natarajan" } },
  action: "employee.updated",
  entityType: "employee",
  entityId: "00000000-0000-7000-8000-0000000000a5",
  requestId: "req_7Hk2p9",
  details: { fields: ["firstName", "mobilePhone"] },
  ...over,
});

describe("AuditLog", () => {
  it("opens an event in a side sheet with Overview and Raw tabs, and steps to the next event (UX-B-042)", async () => {
    const { api } = routedApi((c) => (c.url === "/audit-events" ? [200, page([event("a1"), event("a2", { action: "user.sessions_revoked" })])] : [500]));
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    const table = await screen.findByRole("table", { name: "Audit events" });
    await user.click(within(table).getByRole("button", { name: "View employee.updated" }));
    let sheet = await screen.findByRole("dialog", { name: "employee.updated" });
    expect(within(sheet).getByRole("tab", { name: "Overview" }).getAttribute("aria-selected")).toBe("true");
    await user.click(within(sheet).getByRole("tab", { name: "Raw" }));
    expect(within(sheet).getByRole("tabpanel").textContent).toContain('"fields"');
    expect(within(sheet).getByRole("button", { name: "Previous event" })).toHaveProperty("disabled", true);
    await user.click(within(sheet).getByRole("button", { name: "Next event" }));
    sheet = await screen.findByRole("dialog", { name: "user.sessions_revoked" });
    expect(within(sheet).getByRole("button", { name: "Next event" })).toHaveProperty("disabled", true);
  });

  it("shows the action in words with its code, the module from the action, and a View button (UX-B-041)", async () => {
    const { api } = routedApi((c) => (c.url === "/audit-events" ? [200, page([event("a1")])] : [500]));
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    const table = await screen.findByRole("table", { name: "Audit events" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Time", "Actor", "Action", "Module", "Record", "Request ID", "Details"]);
    const row = within(table).getAllByRole("row")[1]!;
    expect(within(row).getByText("Employee updated")).toBeTruthy();
    expect(within(row).getByText("employee.updated")).toBeTruthy();
    expect(within(row).getByRole("button", { name: "View employee.updated" }).textContent).toBe("View");
  });

  it("lists events, filters by action and shows an event's details", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/audit-events"
        ? [200, page(c.search.includes("action=client.created") ? [] : [event("a1"), event("a2", { actor: { type: "system", user: null }, requestId: null, action: "user.sessions_revoked" })])]
        : [500],
    );
    const user = userEvent.setup();
    const { container } = render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    const table = await screen.findByRole("table", { name: "Audit events" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]!.textContent).toMatch(/8 Dec 2026, 10:12:04.*Divya Natarajan.*employee\.updated.*employee.*req_7Hk2p9/);
    expect(rows[2]!.textContent).toMatch(/System.*user\.sessions_revoked.*—/);
    expect(screen.getByText("Audit records can't be edited or deleted.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(rows[1]!).getByRole("button", { name: "View employee.updated" }));
    const dialog = await screen.findByRole("dialog", { name: "employee.updated" });
    expect(dialog.textContent).toMatch(/Divya Natarajan.*req_7Hk2p9/);
    expect(dialog.textContent).toContain("firstName, mobilePhone");
    await user.keyboard("{Escape}");

    await user.type(screen.getByLabelText("Action"), "Not valid");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByText(/Use an action name such as/)).toBeTruthy();
    await user.clear(screen.getByLabelText("Action"));
    await user.type(screen.getByLabelText("Action"), "client.created");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("No events match these filters")).toBeTruthy();
    expect(calls.at(-1)!.search).toMatch(/action=client\.created/);
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByRole("table", { name: "Audit events" })).toBeTruthy();
  });

  it("turns the date range into the business day's bounds", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/audit-events" ? [200, page([])] : [500]));
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    await screen.findByText("No audit events yet");
    await user.type(screen.getByLabelText("From"), "2026-12-01");
    await user.type(screen.getByLabelText("To"), "2026-12-07");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await screen.findByText("No events match these filters");
    const q = new URLSearchParams(calls.at(-1)!.search);
    expect(q.get("from")).toBe("2026-11-30T18:30:00.000Z");
    expect(q.get("to")).toBe("2026-12-07T18:30:00.000Z");
  });

  // Z-09a (D-08): the export runs in the background; the starter downloads the file once it is ready.
  it("exports the filtered period to CSV and offers the file when it is ready", async () => {
    let polls = 0;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/audit-events") return [200, page([event("a1")])];
      if (c.url === "/audit-events/exports" && c.method === "POST")
        return [202, { id: "op1", kind: "audit_export", status: "queued", createdAt: "2026-12-20T06:00:00Z", completedAt: null, result: null, error: null }];
      if (c.url === "/operations/op1") {
        polls += 1;
        return polls < 2
          ? [200, { id: "op1", kind: "audit_export", status: "queued", createdAt: "2026-12-20T06:00:00Z", completedAt: null, result: null, error: null }]
          : [200, { id: "op1", kind: "audit_export", status: "succeeded", createdAt: "2026-12-20T06:00:00Z", completedAt: "2026-12-20T06:00:05Z",
              result: { fileId: "f1", rowCount: 412, expiresAt: "2026-12-21T06:00:05Z" }, error: null }];
      }
      if (c.url === "/files/f1/download-link") return [200, { url: "https://hrms.test/storage/x", expiresAt: "2026-12-20T06:05:00Z" }];
      return [500];
    });
    const opened: string[] = [];
    const user = userEvent.setup();
    const { container } = render(<AuditLog api={api} timeZone="Asia/Kolkata" canExport pollMs={1} openUrl={(u) => opened.push(u)} header={{ title: "Audit log" }} />);
    await screen.findByRole("table", { name: "Audit events" });
    // UX-B-040: Export log is a header action, not part of the filter form.
    const exportButton = screen.getByRole("button", { name: "Export log" });
    expect(screen.getByRole("form", { name: "Filter audit events" }).contains(exportButton)).toBe(false);
    expect(exportButton.closest("div.rounded-\\[14px\\]")?.querySelector("h1")?.textContent).toBe("Audit log");
    await user.type(screen.getByLabelText("Action"), "employee.updated");
    await user.type(screen.getByLabelText("From"), "2026-12-01");
    await user.type(screen.getByLabelText("To"), "2026-12-07");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await user.click(await screen.findByRole("button", { name: "Export log" }));
    const start = calls.find((c) => c.url === "/audit-events/exports")!;
    expect(start.body).toEqual({ from: "2026-11-30T18:30:00.000Z", to: "2026-12-07T18:30:00.000Z", action: "employee.updated" });
    expect(start.headers.get("idempotency-key")).toBeTruthy();
    await screen.findByText("Audit export ready");
    expect(screen.getByRole("status").textContent).toMatch(/412 events\. Only you can download it; it is deleted after 24 hours\./);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(opened).toEqual(["https://hrms.test/storage/x"]);
  });

  it("exports the last 30 days when no period is chosen", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/audit-events") return [200, page([event("a1")])];
      if (c.url === "/audit-events/exports") return [409, { code: "export_running" }];
      return [500];
    });
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" canExport pollMs={1} now={() => new Date("2026-12-20T06:00:00Z")} />);
    await screen.findByRole("table", { name: "Audit events" });
    await user.click(screen.getByRole("button", { name: "Export log" }));
    const start = calls.find((c) => c.url === "/audit-events/exports")!;
    expect(start.body).toEqual({ from: "2026-11-20T18:30:00.000Z", to: "2026-12-20T18:30:00.000Z" });
    expect(await screen.findByText("Another export is running in your company. Try again when it finishes.")).toBeTruthy();
  });

  it("explains each refusal and failure of an export", async () => {
    let answer: [number, unknown] = [409, { code: "export_limit" }];
    const { api } = routedApi((c) => {
      if (c.url === "/audit-events") return [200, page([event("a1")])];
      if (c.url === "/audit-events/exports") return answer;
      if (c.url === "/operations/op2")
        return [200, { id: "op2", kind: "audit_export", status: "failed", createdAt: "2026-12-20T06:00:00Z", completedAt: "2026-12-20T06:00:05Z", result: null,
          error: { type: "about:blank", title: "Too many rows", status: 422, code: "too_many_rows" } }];
      return [500];
    });
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" canExport pollMs={1} />);
    await screen.findByRole("table", { name: "Audit events" });
    await user.click(screen.getByRole("button", { name: "Export log" }));
    expect(await screen.findByText("You have reached today's export limit. Try again tomorrow.")).toBeTruthy();
    answer = [202, { id: "op2", kind: "audit_export", status: "queued", createdAt: "2026-12-20T06:00:00Z", completedAt: null, result: null, error: null }];
    await user.click(screen.getByRole("button", { name: "Export log" }));
    expect(await screen.findByText("This period has more than 100,000 events. Choose a shorter period and export again.")).toBeTruthy();
  });

  it("offers no export without the export permission", async () => {
    const { api } = routedApi((c) => (c.url === "/audit-events" ? [200, page([event("a1")])] : [500]));
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    await screen.findByRole("table", { name: "Audit events" });
    expect(screen.queryByRole("button", { name: "Export log" })).toBeNull();
  });

  it("says when access is refused", async () => {
    const { api } = routedApi(() => [403, { code: "forbidden" }]);
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText(/audit log needs access for all branches/)).toBeTruthy();
  });
});
