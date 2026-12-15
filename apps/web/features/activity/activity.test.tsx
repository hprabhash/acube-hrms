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

    await user.click(within(rows[1]!).getByRole("button", { name: "Details of employee.updated" }));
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

  it("says when access is refused", async () => {
    const { api } = routedApi(() => [403, { code: "forbidden" }]);
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText(/audit log needs access for all branches/)).toBeTruthy();
  });
});
