// The notifications page (IMP-136 point 7; Notifications.dc.html L1068-1112): the header with
// Preferences and Mark all as read, the filter tabs (All, Unread, the five categories), the day
// groups in the company's time zone, a row's call to action and Mark as read, paging, and the
// loading, empty and error states.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { CHANGED } from "./notifications-client";
import { NotificationsPage } from "./notifications-page";

const NOW = new Date("2026-12-12T06:30:00Z"); // 12:00 in Kolkata
const TZ = "Asia/Kolkata";
const note = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  type: "leave.approved",
  category: "approvals",
  title: `Title ${id}`,
  body: null,
  linkPath: "/leave",
  createdAt: "2026-12-12T04:35:00Z",
  readAt: null,
  deliveries: [],
  ...over,
});
const page = (data: unknown[], nextCursor: string | null = null) => ({ data, page: { limit: 25, nextCursor } });

// Next's Link navigates on click; the tests stop that before React sees the click, so only the
// row's own handler runs.
const stopNavigation = (e: Event) => e.preventDefault();
beforeEach(() => document.addEventListener("click", stopNavigation, true));
afterEach(() => document.removeEventListener("click", stopNavigation, true));

function api(route?: (c: Call) => [number, unknown?] | undefined) {
  return routedApi((c) => {
    const own = route?.(c);
    if (own) return own;
    if (c.url === "/me/notifications/unread-count") return [200, { unread: 2 }];
    if (c.url === "/me/notifications")
      return [
        200,
        page([
          note("n1", { title: "Your payslip for November 2026 is ready", category: "payroll", linkPath: "/me/payroll" }),
          note("n2", { createdAt: "2026-12-11T12:12:00Z", readAt: "2026-12-11T13:00:00Z" }),
          note("n3", { category: "system", createdAt: "2026-11-27T05:00:00Z", linkPath: "//evil.example/x" }),
        ]),
      ];
    return [500];
  });
}

describe("NotificationsPage", () => {
  it("draws the header, the tabs and the day groups with each row's time, link and unread mark", async () => {
    const { api: client } = api();
    const { container } = render(<NotificationsPage api={client} timeZone={TZ} now={NOW} />);
    expect(screen.getByRole("heading", { level: 1, name: "Notifications" })).toBeTruthy();
    expect(screen.getByText("Updates about your requests, approvals, payroll and the system.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Preferences" }).getAttribute("href")).toBe("/me/profile/notifications");

    const panel = await screen.findByRole("tabpanel", { name: "All" });
    const today = await within(panel).findByRole("list", { name: "Today" });
    const tabs = screen.getByRole("tablist", { name: "Filter" });
    await within(tabs).findByText("2");
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["All", "Unread2", "Approvals", "Payroll", "System", "Announcements", "Help desk"]);
    expect(within(tabs).getByRole("tab", { name: "All" }).getAttribute("aria-selected")).toBe("true");

    const row = within(today).getByRole("listitem");
    expect(row.textContent).toMatch(/Your payslip for November 2026 is ready.*Unread.*10:05/);
    expect(within(row).getByRole("link", { name: "View payslips" }).getAttribute("href")).toBe("/me/payroll");
    expect(within(row).getByRole("button", { name: "Mark as read: Your payslip for November 2026 is ready" })).toBeTruthy();

    const yesterday = within(panel).getByRole("list", { name: "Yesterday" });
    expect(yesterday.textContent).toContain("Yesterday, 17:42");
    expect(within(yesterday).queryByRole("button", { name: /Mark as read/ })).toBeNull();

    // A link that leaves the site is never offered.
    const earlier = within(panel).getByRole("list", { name: "Earlier" });
    expect(earlier.textContent).toContain("27 Nov");
    expect(within(earlier).queryByRole("link")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("filters by tab: unread only, or one category", async () => {
    const { api: client, calls } = api();
    const user = userEvent.setup();
    render(<NotificationsPage api={client} timeZone={TZ} now={NOW} />);
    await screen.findByRole("list", { name: "Today" });
    await user.click(screen.getByRole("tab", { name: /^Unread/ }));
    expect(screen.getByRole("tab", { name: /^Unread/ }).getAttribute("aria-selected")).toBe("true");
    await screen.findByRole("tabpanel", { name: /^Unread/ });
    expect(calls.filter((c) => c.url === "/me/notifications").at(-1)!.search).toContain("unreadOnly=true");
    await user.click(screen.getByRole("tab", { name: "Help desk" }));
    await screen.findByRole("tabpanel", { name: "Help desk" });
    expect(calls.filter((c) => c.url === "/me/notifications").at(-1)!.search).toContain("category=helpdesk");
  });

  it("moves between tabs with the arrow keys", async () => {
    const { api: client } = api();
    const user = userEvent.setup();
    render(<NotificationsPage api={client} timeZone={TZ} now={NOW} />);
    await screen.findByRole("list", { name: "Today" });
    screen.getByRole("tab", { name: "All" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /^Unread/ }));
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Help desk" }));
    expect(screen.getByRole("tab", { name: "Help desk" }).getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "All" }));
  });

  it("marks one read with its button or by opening it, and tells the bell", async () => {
    let changed = 0;
    const onChange = () => changed++;
    window.addEventListener(CHANGED, onChange);
    const { api: client, calls } = api((c) => (c.method === "POST" && c.url.endsWith("/read") ? [204] : undefined));
    const user = userEvent.setup();
    render(<NotificationsPage api={client} timeZone={TZ} now={NOW} />);
    const today = await screen.findByRole("list", { name: "Today" });
    await user.click(within(today).getByRole("button", { name: /^Mark as read/ }));
    expect(calls.some((c) => c.method === "POST" && c.url === "/me/notifications/n1/read")).toBe(true);
    expect(within(today).queryByRole("button", { name: /^Mark as read/ })).toBeNull();
    expect(within(today).getByRole("listitem").textContent).not.toContain("Unread");
    expect(changed).toBeGreaterThan(0);

    const before = calls.length;
    fireEvent.click(within(today).getByRole("link", { name: "View payslips" }));
    // Already read: opening it again marks nothing.
    expect(calls.length).toBe(before);
    window.removeEventListener(CHANGED, onChange);
  });

  it("marks an unread one read when its link is opened", async () => {
    const { api: client, calls } = api((c) => (c.method === "POST" && c.url.endsWith("/read") ? [204] : undefined));
    render(<NotificationsPage api={client} timeZone={TZ} now={NOW} />);
    const today = await screen.findByRole("list", { name: "Today" });
    await act(async () => fireEvent.click(within(today).getByRole("link", { name: "View payslips" })));
    expect(calls.some((c) => c.method === "POST" && c.url === "/me/notifications/n1/read")).toBe(true);
  });

  it("marks all read, for one category when filtered, and says how many", async () => {
    const { api: client, calls } = api((c) =>
      c.url === "/me/notifications/read-all"
        ? [200, { marked: c.search.includes("category") ? 1 : 2 }]
        : c.url === "/me/notifications" && c.search.includes("category=payroll")
          ? [200, page([note("p1", { category: "payroll", title: "A newer payslip" })])]
          : undefined,
    );
    const user = userEvent.setup();
    render(<NotificationsPage api={client} timeZone={TZ} now={NOW} />);
    await screen.findByRole("list", { name: "Today" });
    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(await screen.findByRole("status", { name: "2 notifications marked as read" })).toBeTruthy();
    expect(calls.find((c) => c.url === "/me/notifications/read-all")!.search).toBe("");

    await user.click(screen.getByRole("tab", { name: "Payroll" }));
    await screen.findByRole("tabpanel", { name: "Payroll" });
    await user.click(screen.getByRole("button", { name: "Mark all as read in Payroll" }));
    expect(await screen.findByRole("status", { name: "1 notification marked as read" })).toBeTruthy();
    expect(calls.filter((c) => c.url === "/me/notifications/read-all").at(-1)!.search).toBe("?category=payroll");
  });

  it("disables Mark all as read when nothing is unread, and says a failure", async () => {
    const quiet = api((c) => (c.url === "/me/notifications/unread-count" ? [200, { unread: 0 }] : c.url === "/me/notifications" ? [200, page([note("n2", { readAt: "2026-12-12T05:00:00Z" })])] : undefined));
    const { unmount } = render(<NotificationsPage api={quiet.api} timeZone={TZ} now={NOW} />);
    await screen.findByRole("list", { name: "Today" });
    expect((screen.getByRole("button", { name: "Mark all as read" }) as HTMLButtonElement).disabled).toBe(true);
    unmount();

    const failing = api((c) => (c.url === "/me/notifications/read-all" ? [503] : undefined));
    const user = userEvent.setup();
    render(<NotificationsPage api={failing.api} timeZone={TZ} now={NOW} />);
    await screen.findByRole("list", { name: "Today" });
    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect((await screen.findByRole("alert")).textContent).toContain("ACUBE is unavailable right now");
  });

  it("shows the next page on Show more", async () => {
    const { api: client } = api((c) =>
      c.url === "/me/notifications" ? [200, c.search.includes("cursor=") ? page([note("n9", { createdAt: "2026-11-01T05:00:00Z" })]) : page([note("n1")], "next")] : undefined,
    );
    const user = userEvent.setup();
    render(<NotificationsPage api={client} timeZone={TZ} now={NOW} />);
    await user.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Title n9")).toBeTruthy();
    expect(screen.getByText("Title n1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("asks for a page once however often Show more is pressed, and drops a page for another tab (Codex Medium)", async () => {
    let release: () => void = () => {};
    const { api: client, calls } = api((c) => {
      if (c.url !== "/me/notifications") return undefined;
      if (!c.search.includes("cursor=")) return [200, page([note(c.search.includes("category") ? "h1" : "n1", c.search.includes("category") ? { category: "helpdesk" } : {})], "next")];
      return new Promise((done) => (release = () => done([200, page([note("n9", { createdAt: "2026-11-01T05:00:00Z" })])]))) as never;
    });
    const user = userEvent.setup();
    render(<NotificationsPage api={client} timeZone={TZ} now={NOW} />);
    const more = await screen.findByRole("button", { name: "Show more" });
    await user.click(more);
    await user.click(more);
    expect(calls.filter((c) => c.search.includes("cursor=")).length).toBe(1);
    await user.click(screen.getByRole("tab", { name: "Help desk" }));
    await screen.findByText("Title h1");
    await act(async () => release());
    expect(screen.queryByText("Title n9")).toBeNull();
  });

  it("offers Mark all as read for visible unread rows when the count can't be read (Codex Medium)", async () => {
    const { api: client } = api((c) => (c.url === "/me/notifications/unread-count" ? [500] : undefined));
    render(<NotificationsPage api={client} timeZone={TZ} now={NOW} />);
    await screen.findByRole("list", { name: "Today" });
    expect((screen.getByRole("button", { name: "Mark all as read" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("says when there is nothing, and offers a retry when the list fails", async () => {
    const empty = api((c) => (c.url === "/me/notifications" ? [200, page([])] : undefined));
    const { unmount } = render(<NotificationsPage api={empty.api} timeZone={TZ} now={NOW} />);
    expect(await screen.findByText("You're all caught up")).toBeTruthy();
    expect(screen.getByText("New notifications will appear here.")).toBeTruthy();
    unmount();

    let fail = true;
    const broken = api((c) => (c.url === "/me/notifications" && fail ? [500] : undefined));
    const user = userEvent.setup();
    render(<NotificationsPage api={broken.api} timeZone={TZ} now={NOW} />);
    const alert = await screen.findByRole("alert");
    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("list", { name: "Today" })).toBeTruthy();
  });

  // UX-A-042 (Notifications.dc.html L1085-1086): the count read gives the unread notifications of
  // each category, so each category tab shows its own, said as unread and never as a total.
  it("shows each category's unread count on its tab when the count gives them (UX-A-042)", async () => {
    let byCategory = { approvals: 3, payroll: 1, system: 0, announcements: 12, helpdesk: 0 };
    const { api: client, calls } = api((c) => (c.url === "/me/notifications/unread-count" ? [200, { unread: Object.values(byCategory).reduce((a, b) => a + b, 0), byCategory }] : undefined));
    const user = userEvent.setup();
    const { container } = render(<NotificationsPage api={client} timeZone={TZ} now={NOW} />);
    await screen.findByRole("list", { name: "Today" });
    const tabs = screen.getByRole("tablist", { name: "Filter" });
    // Each tab as it is named: the figure is the unread ones, in words.
    for (const name of ["All", "Approvals, 3 unread", "Payroll, 1 unread", "System, 0 unread", "Announcements, 12 unread", "Help desk, 0 unread"])
      expect(await within(tabs).findByRole("tab", { name })).toBeTruthy();
    expect(within(tabs).getByRole("tab", { name: /^Unread/ }).textContent).toBe("Unread16");
    // As drawn: the figure alone beside the name, and none on All (the API gives no total).
    const chip = (name: RegExp) => within(tabs).getByRole("tab", { name }).querySelector("[data-unread]")?.textContent ?? null;
    expect([chip(/^All/), chip(/^Approvals/), chip(/^Payroll/), chip(/^System/), chip(/^Announcements/), chip(/^Help desk/)]).toEqual([null, "3", "1", "0", "12", "0"]);
    expect(await axeViolations(container)).toEqual([]);

    // The tab still filters, and its panel takes the tab's name.
    await user.click(within(tabs).getByRole("tab", { name: /^Approvals/ }));
    await screen.findByRole("tabpanel", { name: /^Approvals/ });
    expect(calls.filter((c) => c.url === "/me/notifications").at(-1)!.search).toContain("category=approvals");

    // A change elsewhere (the bell, a row marked read) is counted again.
    byCategory = { ...byCategory, approvals: 2 };
    act(() => void window.dispatchEvent(new Event(CHANGED)));
    expect(await within(tabs).findByRole("tab", { name: "Approvals, 2 unread" })).toBeTruthy();
  });

  it("has no category counts when the count gives none or cannot be read (UX-A-042)", async () => {
    const plain = api();
    const { unmount } = render(<NotificationsPage api={plain.api} timeZone={TZ} now={NOW} />);
    const tabs = screen.getByRole("tablist", { name: "Filter" });
    await within(tabs).findByText("2");
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["All", "Unread2", "Approvals", "Payroll", "System", "Announcements", "Help desk"]);
    expect(tabs.querySelector("[data-unread]")).toBeNull();
    unmount();

    const failing = api((c) => (c.url === "/me/notifications/unread-count" ? [500] : undefined));
    render(<NotificationsPage api={failing.api} timeZone={TZ} now={NOW} />);
    await screen.findByRole("list", { name: "Today" });
    await waitFor(() => expect(screen.getByRole("tablist", { name: "Filter" }).querySelector("[data-unread], [data-unread-space]")).toBeNull());
    expect(within(screen.getByRole("tablist", { name: "Filter" })).getAllByRole("tab").map((t) => t.textContent)).toEqual(["All", "Unread", "Approvals", "Payroll", "System", "Announcements", "Help desk"]);
  });
});
