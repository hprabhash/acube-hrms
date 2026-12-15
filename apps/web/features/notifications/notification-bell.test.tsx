// The header bell (IMP-136 point 7; Notifications.dc.html L1002): a link to /notifications whose
// name carries the real unread count, read at most every 60 seconds while the page is visible,
// again on focus and when the page shows, and never while it is hidden.
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { announceChange } from "./notifications-client";
import { NotificationBell } from "./notification-bell";

let visibility: DocumentVisibilityState = "visible";
beforeEach(() => {
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
});
afterEach(() => vi.useRealTimers());

const counter = (start: number) => {
  let unread = start;
  const r = routedApi((c) => (c.url === "/me/notifications/unread-count" ? [200, { unread }] : [500]));
  return { ...r, set: (n: number) => (unread = n), reads: () => r.calls.filter((c) => c.url === "/me/notifications/unread-count").length };
};

describe("NotificationBell", () => {
  it("is a link to the notifications page named with the unread count, with the design's dot", async () => {
    const { api } = counter(3);
    const { container } = render(<NotificationBell api={api} />);
    const link = await screen.findByRole("link", { name: "Notifications, 3 unread" });
    expect(link.getAttribute("href")).toBe("/notifications");
    expect(link.querySelector("[data-unread-dot]")).not.toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is a plain link without a dot when nothing is unread or the count fails", async () => {
    const zero = counter(0);
    const { unmount } = render(<NotificationBell api={zero.api} />);
    const link = await screen.findByRole("link", { name: "Notifications" });
    expect(link.querySelector("[data-unread-dot]")).toBeNull();
    unmount();
    render(<NotificationBell api={routedApi(() => [500]).api} />);
    expect(await screen.findByRole("link", { name: "Notifications" })).toBeTruthy();
  });

  it("reads again every 60 seconds while visible, and not while hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const c = counter(1);
    render(<NotificationBell api={c.api} />);
    await screen.findByRole("link", { name: "Notifications, 1 unread" });
    expect(c.reads()).toBe(1);
    c.set(4);
    await act(() => vi.advanceTimersByTimeAsync(59_000));
    expect(c.reads()).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(await screen.findByRole("link", { name: "Notifications, 4 unread" })).toBeTruthy();
    expect(c.reads()).toBe(2);

    visibility = "hidden";
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(c.reads()).toBe(2);

    c.set(7);
    visibility = "visible";
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(await screen.findByRole("link", { name: "Notifications, 7 unread" })).toBeTruthy();
    expect(c.reads()).toBe(3);
  });

  it("reads again on focus and when notifications are marked read", async () => {
    const c = counter(2);
    render(<NotificationBell api={c.api} />);
    await screen.findByRole("link", { name: "Notifications, 2 unread" });
    c.set(5);
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(await screen.findByRole("link", { name: "Notifications, 5 unread" })).toBeTruthy();
    c.set(0);
    await act(async () => announceChange());
    expect(await screen.findByRole("link", { name: "Notifications" })).toBeTruthy();
  });
});
