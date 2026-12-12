// Notifications (01-05; NOTIF-001, NOTIF-003) and the audit log (15-03; AUD-001): the bell's
// unread count, the inbox with its unread filter and mark-read, mandatory preferences, and
// the filtered, paged audit log with an event's details.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AuditLog } from "./audit-log";
import { NotificationBell, NotificationsPanel, Preferences, relativeTime } from "./notifications";

const NOW = new Date("2026-12-11T10:00:00Z");
const note = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  type: "security.access_removed",
  title: `Title ${id}`,
  body: null,
  linkPath: "/me/profile/security",
  createdAt: "2026-12-11T09:30:00Z",
  readAt: null,
  deliveries: [],
  ...over,
});
const page = (data: unknown[], nextCursor: string | null = null) => ({ data, page: { limit: 25, nextCursor } });

describe("relativeTime", () => {
  it("says how long ago, then the date", () => {
    expect(relativeTime("2026-12-11T09:59:40Z", NOW)).toBe("Just now");
    expect(relativeTime("2026-12-11T09:30:00Z", NOW)).toBe("30 min ago");
    expect(relativeTime("2026-12-11T05:00:00Z", NOW)).toBe("5 h ago");
    expect(relativeTime("2026-12-06T05:00:00Z", NOW)).toBe("6 Dec 2026");
  });
});

describe("NotificationBell", () => {
  it("says the unread count in its name and shows the design's dot (IMP-075)", async () => {
    const { api } = routedApi((c) => (c.url === "/me/notifications/unread-count" ? [200, { unread: 3 }] : [500]));
    render(<NotificationBell api={api} />);
    const link = await screen.findByRole("link", { name: "Notifications, 3 unread" });
    expect(link.getAttribute("href")).toBe("/notifications");
    expect(link.querySelector("[data-unread-dot]")).not.toBeNull();
  });

  it("counts again when a notification is marked read", async () => {
    let unread = 2;
    const { api } = routedApi((c) => {
      if (c.url === "/me/notifications/unread-count") return [200, { unread }];
      if (c.url === "/me/notifications/n1/read") {
        unread = 1;
        return [204];
      }
      if (c.url === "/me/notifications") return [200, page([note("n1")])];
      return [500];
    });
    const user = userEvent.setup();
    render(
      <>
        <NotificationBell api={api} />
        <NotificationsPanel api={api} now={NOW} />
      </>,
    );
    await screen.findByRole("link", { name: "Notifications, 2 unread" });
    await user.click(await screen.findByRole("button", { name: "Mark read: Title n1" }));
    expect(await screen.findByRole("link", { name: "Notifications, 1 unread" })).toBeTruthy();
  });

  it("is a plain link when nothing is unread or the count fails", async () => {
    const { api } = routedApi(() => [500]);
    render(<NotificationBell api={api} />);
    expect(await screen.findByRole("link", { name: "Notifications" })).toBeTruthy();
  });
});

describe("NotificationsPanel", () => {
  it("opens only paths inside the app, never another site", async () => {
    const { api } = routedApi((c) =>
      c.url === "/me/notifications"
        ? [200, page([note("n1", { linkPath: "//evil.example/x" }), note("n2", { linkPath: "/\\evil.example" }), note("n3")])]
        : [500],
    );
    render(<NotificationsPanel api={api} now={NOW} />);
    await screen.findByText("Title n3");
    const opens = screen.getAllByRole("link", { name: /Open/ });
    expect(opens.map((a) => a.getAttribute("href"))).toEqual(["/me/profile/security"]);
  });

  it("lists notifications, filters unread and marks one read", async () => {
    let read = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/notifications/n1/read" && c.method === "POST") {
        read = true;
        return [204];
      }
      if (c.url === "/me/notifications")
        return [200, page(c.search.includes("unreadOnly") ? (read ? [] : [note("n1")]) : [note("n1", read ? { readAt: "2026-12-11T09:45:00Z" } : {}), note("n2", { readAt: "2026-12-10T09:00:00Z" })])];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<NotificationsPanel api={api} now={NOW} />);
    const list = await screen.findByRole("list", { name: "Notifications" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toMatch(/Unread.*Title n1.*30 min ago/);
    expect(within(items[0]!).getByRole("link", { name: "Open" }).getAttribute("href")).toBe("/me/profile/security");
    expect(within(items[1]!).queryByRole("button", { name: /Mark read/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(items[0]!).getByRole("button", { name: "Mark read: Title n1" }));
    expect(calls.some((c) => c.method === "POST" && c.url === "/me/notifications/n1/read")).toBe(true);
    await screen.findByText((_, el) => el?.tagName === "LI" && !el.textContent?.includes("Unread") && !!el.textContent?.includes("Title n1"));
    await user.click(screen.getByRole("button", { name: "Unread" }));
    expect(await screen.findByText("You're all caught up")).toBeTruthy();
  });

  it("says when there are none, and offers more when there are", async () => {
    const { api } = routedApi((c) => (c.url === "/me/notifications" ? [200, c.search.includes("cursor=") ? page([note("n9")]) : page([note("n1")], "next")] : [500]));
    const user = userEvent.setup();
    render(<NotificationsPanel api={api} now={NOW} />);
    await user.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Title n9")).toBeTruthy();
    expect(screen.getByText("Title n1")).toBeTruthy();

    const empty = routedApi((c) => (c.url === "/me/notifications" ? [200, page([])] : [500]));
    render(<NotificationsPanel api={empty.api} now={NOW} />);
    expect(await screen.findByText("No notifications yet")).toBeTruthy();
  });
});

describe("Preferences", () => {
  it("shows every preference on and locked when mandatory", async () => {
    const { api } = routedApi((c) =>
      c.url === "/me/notification-preferences"
        ? [200, { data: [{ notificationType: "security.access_removed", channel: "in_app", enabled: true, mandatory: true }] }]
        : [500],
    );
    const { container } = render(<Preferences api={api} />);
    const table = await screen.findByRole("table", { name: "Notification preferences" });
    const box = within(table).getByRole("checkbox", { name: "Access was removed from an account, in app" });
    expect((box as HTMLInputElement).checked).toBe(true);
    expect((box as HTMLInputElement).disabled).toBe(true);
    expect(table.textContent).toContain("Required");
    expect(await axeViolations(container)).toEqual([]);
  });
});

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
