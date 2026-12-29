// The audit log (15-03; AUD-001): the filtered, paged audit log with an event's details. The
// notification screens' tests are in features/notifications (IMP-136).
import { act, render, screen, waitFor, within } from "@testing-library/react";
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
  result: "success",
  ip: "203.0.113.10",
  client: null,
  sensitive: null,
  changes: null,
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
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Time", "Actor", "Action", "Module", "Result", "IP address", "Details"]);
    const row = within(table).getAllByRole("row")[1]!;
    expect(within(row).getByText("Employee updated")).toBeTruthy();
    expect(within(row).getByText("employee.updated")).toBeTruthy();
    expect(within(row).getByRole("button", { name: "View employee.updated" }).textContent).toBe("View");
  });

  it("lists events, filters by action and shows an event's details", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/audit-events"
        ? [200, page(c.search.includes("action=client.created") ? [] : [event("a1"), event("a2", { actor: { type: "system", user: null }, requestId: null, ip: null, action: "user.sessions_revoked" })])]
        : [500],
    );
    const user = userEvent.setup();
    const { container } = render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    const table = await screen.findByRole("table", { name: "Audit events" });
    const rows = within(table).getAllByRole("row");
    // UX-B-041: the row has the design's Result and IP address; the record and request ID are in the sheet.
    expect(rows[1]!.textContent).toMatch(/8 Dec 2026, 10:12:04.*Divya Natarajan.*employee\.updated.*Employee.*Success.*203\.0\.113\.10/);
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

// UX-B-039 (Audit.dc.html L1017-1025): the key figures come from GET /audit-events/summary, a
// request of their own that can take longer than the list, so the list never waits for it.
describe("AuditLog key figures (UX-B-039)", () => {
  const summary = { date: "2026-12-08", eventsToday: 1412, failedSignInsToday: 3, sensitiveViewsToday: 2 };

  it("shows today's figures from their own request, with the events on screen before they arrive", async () => {
    let release: () => void = () => {};
    const { api, calls } = routedApi(async (c) => {
      if (c.url === "/audit-events/summary") {
        await new Promise<void>((done) => (release = done));
        return [200, summary];
      }
      return c.url === "/audit-events" ? [200, page([event("a1")])] : [500];
    });
    const { container } = render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    // The list is there while the figures still load: their tiles hold the place, without a figure.
    await screen.findByRole("table", { name: "Audit events" });
    const figures = screen.getByRole("region", { name: "Key figures" });
    expect(figures.getAttribute("aria-busy")).toBe("true");
    expect(within(figures).getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual(["Events today", "Sensitive views", "Failed sign-ins today"]);
    expect(within(figures).queryByText("1,412")).toBeNull();
    await act(async () => release());
    expect(await within(figures).findByText("1,412")).toBeTruthy();
    expect(within(within(figures).getByRole("group", { name: "Failed sign-ins today" })).getByText("3")).toBeTruthy();
    expect(within(figures).getByText("All recorded actions on 8 Dec 2026")).toBeTruthy();
    expect(figures.getAttribute("aria-busy")).toBeNull();
    // D-80 (4): the sensitive views are the API's count, never made up here.
    expect(within(within(figures).getByRole("group", { name: "Sensitive views" })).getByText("2")).toBeTruthy();
    expect(calls.filter((c) => c.url === "/audit-events/summary")).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("leaves the events usable when the figures fail, and reads them again on Try again", async () => {
    let fail = true;
    const { api } = routedApi((c) => {
      if (c.url === "/audit-events/summary") return fail ? [500] : [200, summary];
      return c.url === "/audit-events" ? [200, page([event("a1")])] : [500];
    });
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    const table = await screen.findByRole("table", { name: "Audit events" });
    const figures = screen.getByRole("region", { name: "Key figures" });
    const again = await within(figures).findByRole("button", { name: "Could not load events today. Try again" });
    expect(within(figures).getByRole("button", { name: "Could not load failed sign-ins today. Try again" })).toBeTruthy();
    // The list still works: an event opens.
    await user.click(within(table).getByRole("button", { name: "View employee.updated" }));
    await user.keyboard("{Escape}");
    fail = false;
    await user.click(again);
    expect(await within(figures).findByText("1,412")).toBeTruthy();
    expect(within(figures).queryByRole("button")).toBeNull();
  });

  // D-77 (UX-B-039): the design's Retention cell, the audit log's term from the retention settings,
  // for a viewer who may read them (organization.settings.view); never asked for without it.
  it("adds the audit log's retention term for a viewer who may read the retention settings", async () => {
    const audit = { key: "audit", kind: "kept", title: "Audit log", covers: "Who did what and when.", countsFrom: null, legalBasis: "Kept as the evidence of every change.", source: "Owner decision", months: null, recommendedMonths: null, customised: false };
    const { api, calls } = routedApi((c) =>
      c.url === "/audit-events/summary" ? [200, summary] : c.url === "/retention-settings" ? [200, { categories: [audit] }] : c.url === "/audit-events" ? [200, page([event("a1")])] : [500],
    );
    const { container } = render(<AuditLog api={api} timeZone="Asia/Kolkata" canSeeRetention />);
    const figures = await screen.findByRole("region", { name: "Key figures" });
    const cell = await within(figures).findByRole("group", { name: "Retention" });
    expect(await within(cell).findByText("Kept")).toBeTruthy();
    expect(within(cell).getByText("No erase option; append-only")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    const other = routedApi((c) => (c.url === "/audit-events/summary" ? [200, summary] : c.url === "/audit-events" ? [200, page([event("a1")])] : [500]));
    render(<AuditLog api={other.api} timeZone="Asia/Kolkata" />);
    await waitFor(() => expect(other.calls.some((c) => c.url === "/audit-events/summary")).toBe(true));
    expect(other.calls.some((c) => c.url === "/retention-settings")).toBe(false);
    expect(calls.filter((c) => c.url === "/retention-settings")).toHaveLength(1);
  });

  it("draws no key figures when the API has none to give or refuses them", async () => {
    for (const status of [404, 403]) {
      const { api } = routedApi((c) => (c.url === "/audit-events/summary" ? [status] : c.url === "/audit-events" ? [200, page([event("a1")])] : [500]));
      const { unmount } = render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
      await screen.findByRole("table", { name: "Audit events" });
      await waitFor(() => expect(screen.queryByRole("region", { name: "Key figures" })).toBeNull());
      unmount();
    }
  });
});

// UX-B-040 (Audit.dc.html L2302): the category segment, sent as GET /audit-events' actionPrefix.
// Only categories that are one real action prefix are offered.
describe("AuditLog categories (UX-B-040)", () => {
  const listCalls = (calls: { url: string; search: string }[]) => calls.filter((c) => c.url === "/audit-events").map((c) => new URLSearchParams(c.search));

  it("filters by category through the action prefix, beside the other filters", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url !== "/audit-events") return [500];
      const q = new URLSearchParams(c.search);
      if (q.get("cursor")) return [200, page([event("a9", { action: "auth.signed_out" })])];
      return q.get("actionPrefix") === "auth" ? [200, page([event("a5", { action: "auth.sign_in_failed" })], "next")] : [200, page([event("a1")])];
    });
    const user = userEvent.setup();
    const { container } = render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    await screen.findByRole("table", { name: "Audit events" });
    const segment = screen.getByRole("group", { name: "Category" });
    expect(within(segment).getAllByRole("button").map((b) => b.textContent)).toEqual(["All", "Sensitive data", "Approvals", "Settings", "Sign-in and security"]);
    expect(within(segment).getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
    expect(listCalls(calls).at(-1)!.get("actionPrefix")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(segment).getByRole("button", { name: "Sign-in and security" }));
    expect(await screen.findByText("auth.sign_in_failed")).toBeTruthy();
    expect(listCalls(calls).at(-1)!.get("actionPrefix")).toBe("auth");
    expect(within(segment).getByRole("button", { name: "Sign-in and security" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/Actions that start with/).textContent).toBe("Actions that start with auth.");
    // The next page is asked for in the same category.
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("auth.signed_out")).toBeTruthy();
    expect([listCalls(calls).at(-1)!.get("actionPrefix"), listCalls(calls).at(-1)!.get("cursor")]).toEqual(["auth", "next"]);

    // The form's filters apply with the category, and keep it.
    await user.type(screen.getByLabelText("Record type"), "session");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect([listCalls(calls).at(-1)!.get("actionPrefix"), listCalls(calls).at(-1)!.get("entityType")]).toEqual(["auth", "session"]));

    await user.click(within(segment).getByRole("button", { name: "Approvals" }));
    await waitFor(() => expect([listCalls(calls).at(-1)!.get("actionPrefix"), listCalls(calls).at(-1)!.get("entityType")]).toEqual(["approval", "session"]));
    // UX-B-040: Settings is every company settings change, not one prefix.
    await user.click(within(segment).getByRole("button", { name: "Settings" }));
    await waitFor(() => expect([listCalls(calls).at(-1)!.get("settings"), listCalls(calls).at(-1)!.get("actionPrefix")]).toEqual(["true", null]));
    await user.click(within(segment).getByRole("button", { name: "All" }));
    await waitFor(() => expect([listCalls(calls).at(-1)!.get("actionPrefix"), listCalls(calls).at(-1)!.get("entityType")]).toEqual([null, "session"]));
    expect(screen.getByText("Every recorded action.")).toBeTruthy();
  });

  it("clears the category with the other filters when nothing matches", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/audit-events" ? [200, page(c.search.includes("actionPrefix") ? [] : [event("a1")])] : [500]));
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    await screen.findByRole("table", { name: "Audit events" });
    await user.click(screen.getByRole("button", { name: "Approvals" }));
    expect(await screen.findByText("No events match these filters")).toBeTruthy();
    // The segment stays while nothing matches, so another category is one press away.
    expect(screen.getByRole("button", { name: "Approvals" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByRole("table", { name: "Audit events" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
    expect(listCalls(calls).at(-1)!.get("actionPrefix")).toBeNull();
  });

  it("says an export is not narrowed by category, and sends none", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/audit-events") return [200, page([event("a1")])];
      if (c.url === "/audit-events/exports") return [409, { code: "export_running" }];
      return [500];
    });
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" canExport pollMs={1} now={() => new Date("2026-12-20T06:00:00Z")} />);
    await screen.findByRole("table", { name: "Audit events" });
    expect(screen.queryByText(/Export log takes the period/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Sign-in and security" }));
    expect(await screen.findByText(/Export log takes the period, action and record type only/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Export log" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/audit-events/exports")).toBeTruthy());
    expect(calls.find((c) => c.url === "/audit-events/exports")!.body).toEqual({ from: "2026-11-20T18:30:00.000Z", to: "2026-12-20T18:30:00.000Z" });
  });
});
