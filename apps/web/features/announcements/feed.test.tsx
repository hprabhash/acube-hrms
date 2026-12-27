// The reader (IMP-116 point 9, a project addition): everyone's feed with pinned posts first and
// unread ones marked; opening a post records the read once and tells the sidebar to count again.
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { FeedPost } from "./announcements-client";
import { AnnouncementFeed } from "./feed";
import { ANNOUNCEMENTS_CHANGED, useUnreadAnnouncements } from "./unread";

const TZ = "Asia/Kolkata";
const NOW = new Date("2026-12-15T06:00:00Z");

const F = (over: Partial<FeedPost>): FeedPost => ({
  id: "f1",
  title: "2027 holiday calendar is out",
  body: "Each branch has its own list.\nOpen Holidays to see yours.",
  audience: { kind: "all", id: null, name: null },
  pinned: true,
  icon: "megaphone",
  publishedAt: "2026-12-15T04:30:00Z",
  read: false,
  readAt: null,
  ...over,
});
const FEED = [
  F({}),
  F({ id: "f2", title: "Updated work-from-home guidelines", pinned: true, read: true, readAt: "2026-12-12T05:00:00Z", publishedAt: "2026-12-11T05:00:00Z" }),
  F({ id: "f3", title: "Coimbatore office: power maintenance", pinned: false, audience: { kind: "branch", id: "b2", name: "Coimbatore" }, publishedAt: "2026-12-14T05:00:00Z" }),
];

function fake(over: (c: Call) => Reply | undefined = () => undefined, data: FeedPost[] = FEED) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/announcements") return [200, { unread: data.filter((p) => !p.read).length, data }];
    const m = /^\/announcements\/(\w+)\/read$/.exec(c.url);
    if (m && c.method === "POST") return [200, { ...data.find((p) => p.id === m[1]), read: true, readAt: NOW.toISOString() }];
    return [404, { status: 404 }];
  });
}

const show = (api: ReturnType<typeof fake>["api"]) => render(<AnnouncementFeed api={api} timeZone={TZ} now={NOW} />);

afterEach(() => {
  window.location.hash = "";
});

describe("AnnouncementFeed", () => {
  it("lists the posts as the API orders them, pinned first, unread marked", async () => {
    const { container } = show(fake().api);
    expect(screen.getByRole("heading", { level: 1, name: "Announcements" })).toBeTruthy();
    const first = await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    expect(screen.getAllByRole("article").map((a) => a.querySelector("h2")?.textContent)).toEqual(FEED.map((p) => p.title));
    expect(within(first).getByText("Pinned")).toBeTruthy();
    expect(within(first).getByText("Unread")).toBeTruthy();
    expect(within(first).getByText("All branches")).toBeTruthy();
    expect(within(first).getByText("Today")).toBeTruthy();
    const read = screen.getByRole("article", { name: "Updated work-from-home guidelines" });
    expect(within(read).queryByText("Unread")).toBeNull();
    expect(within(read).getByText("11 Dec 2026")).toBeTruthy();
    const branch = screen.getByRole("article", { name: "Coimbatore office: power maintenance" });
    expect(within(branch).getByText("Coimbatore")).toBeTruthy();
    expect(within(branch).getByText("Yesterday")).toBeTruthy();
    expect(within(branch).queryByText("Pinned")).toBeNull();
    expect(screen.getByText("2 unread")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("opens a post, records the read once and asks the sidebar to count again", async () => {
    const { api, calls } = fake();
    const heard = vi.fn();
    window.addEventListener(ANNOUNCEMENTS_CHANGED, heard);
    try {
      show(api);
      const first = await screen.findByRole("article", { name: "2027 holiday calendar is out" });
      const toggle = within(first).getByRole("button", { name: "2027 holiday calendar is out" });
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      await userEvent.click(toggle);
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      await waitFor(() => expect(within(first).queryByText("Unread")).toBeNull());
      expect(screen.getByText("1 unread")).toBeTruthy();
      expect(heard).toHaveBeenCalledTimes(1);
      await userEvent.click(toggle);
      await userEvent.click(toggle);
      // Opening a read post again, or one already read, sends nothing.
      await userEvent.click(within(screen.getByRole("article", { name: "Updated work-from-home guidelines" })).getByRole("button", { name: "Updated work-from-home guidelines" }));
      expect(calls.filter((c) => c.method === "POST").map((c) => c.url)).toEqual(["/announcements/f1/read"]);
    } finally {
      window.removeEventListener(ANNOUNCEMENTS_CHANGED, heard);
    }
  });

  it("keeps a post unread and says so when the read cannot be recorded", async () => {
    show(fake((c) => (c.method === "POST" ? [500, { status: 500 }] : undefined)).api);
    const first = await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    await userEvent.click(within(first).getByRole("button", { name: "2027 holiday calendar is out" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not be marked as read/i);
    expect(within(first).getByText("Unread")).toBeTruthy();
  });

  it("opens the post a dashboard link names", async () => {
    window.location.hash = "#announcement-f3";
    const { api, calls } = fake();
    show(api);
    const post = await screen.findByRole("article", { name: "Coimbatore office: power maintenance" });
    await waitFor(() => expect(within(post).getByRole("button", { name: "Coimbatore office: power maintenance" }).getAttribute("aria-expanded")).toBe("true"));
    // Following the link is opening the post, so the read is recorded.
    await waitFor(() => expect(calls.filter((c) => c.method === "POST").map((c) => c.url)).toEqual(["/announcements/f3/read"]));
    expect(screen.getAllByRole("button", { expanded: true })).toHaveLength(1);
  });

  it("opens the linked post when the link's hash arrives after the first render (client navigation)", async () => {
    const { api, calls } = fake();
    show(api);
    // Next's client navigation updates the URL after the new page first renders.
    window.location.hash = "#announcement-f3";
    const post = await screen.findByRole("article", { name: "Coimbatore office: power maintenance" });
    await waitFor(() => expect(within(post).getByRole("button", { name: "Coimbatore office: power maintenance" }).getAttribute("aria-expanded")).toBe("true"));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST").map((c) => c.url)).toEqual(["/announcements/f3/read"]));
  });

  it("opens a post when a link changes the hash on the open page", async () => {
    const { api, calls } = fake();
    show(api);
    const first = await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    window.location.hash = "#announcement-f1";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await waitFor(() => expect(within(first).getByRole("button", { name: "2027 holiday calendar is out" }).getAttribute("aria-expanded")).toBe("true"));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST").map((c) => c.url)).toEqual(["/announcements/f1/read"]));
  });

  it("loads, fails with a retry, and says when there is nothing", async () => {
    let fail = true;
    show(fake((c) => (c.url === "/announcements" && fail ? [500, { status: 500 }] : undefined)).api);
    expect(screen.getByRole("status", { name: "Loading announcements" })).toBeTruthy();
    expect(await screen.findByText(/announcements could not be loaded/i)).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("article", { name: "2027 holiday calendar is out" })).toBeTruthy();
    show(fake(undefined, []).api);
    expect(await screen.findByText("No announcements yet")).toBeTruthy();
  });
});

describe("useUnreadAnnouncements", () => {
  it("counts the unread posts and counts again when told", async () => {
    let unread = 2;
    const { api, calls } = routedApi((c) => (c.url === "/announcements" ? [200, { unread, data: [] }] : [404]));
    const { result } = renderHook(() => useUnreadAnnouncements(api, true));
    await waitFor(() => expect(result.current).toBe(2));
    unread = 1;
    act(() => {
      window.dispatchEvent(new Event(ANNOUNCEMENTS_CHANGED));
    });
    await waitFor(() => expect(result.current).toBe(1));
    expect(calls).toHaveLength(2);
  });

  it("asks nothing when the menu has no counted item, and shows nothing when the count fails", async () => {
    const off = routedApi(() => [200, { unread: 5, data: [] }]);
    const { result } = renderHook(() => useUnreadAnnouncements(off.api, false));
    expect(result.current).toBe(0);
    expect(off.calls).toEqual([]);
    const failing = routedApi(() => [500, { status: 500 }]);
    const { result: r2 } = renderHook(() => useUnreadAnnouncements(failing.api, true));
    await waitFor(() => expect(failing.calls).toHaveLength(1));
    expect(r2.current).toBe(0);
  });
});
