"use client";
// The unread count on the sidebar's Announcements item (IMP-116 point 9). The reader sends
// ANNOUNCEMENTS_CHANGED when it records a read, so the count follows without a reload. A count
// that cannot be read shows nothing: the menu still works and the page says what failed.
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { myFeed } from "./announcements-client";

export const ANNOUNCEMENTS_CHANGED = "acube:announcements-changed";
export const announceRead = () => window.dispatchEvent(new Event(ANNOUNCEMENTS_CHANGED));

/** The caller's unread posts; 0 while unknown. `enabled` is false when no menu item shows it. */
export function useUnreadAnnouncements(api: ApiClient, enabled: boolean): number {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const count = () => void myFeed(api).then((r) => live && r.kind === "ok" && setUnread(r.data.unread));
    count();
    window.addEventListener(ANNOUNCEMENTS_CHANGED, count);
    return () => {
      live = false;
      window.removeEventListener(ANNOUNCEMENTS_CHANGED, count);
    };
  }, [api, enabled]);
  return enabled ? unread : 0;
}
