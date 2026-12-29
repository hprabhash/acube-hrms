"use client";
// The header bell (IMP-136 point 7; Notifications.dc.html L1002): a 32px ghost link to the
// notifications page, named with the real unread count, with the design's primary dot while
// anything is unread. The design draws no popover. The count is read at most every 60 seconds
// while the page is visible, again on focus and when the page shows, never while it is hidden,
// and whenever a screen marks notifications read.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { IconTip } from "@/components/app/kit";
import type { ApiClient } from "@acube/api-client";
import { CHANGED, countUnread } from "./notifications-client";

export const POLL_MS = 60_000;

export function NotificationBell({ api }: { api: ApiClient }) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    let inFlight = false;
    const count = () => {
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      void countUnread(api).then((r) => {
        inFlight = false;
        if (live && r.kind === "ok") setUnread(r.data.unread);
      });
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const start = () => {
      stop();
      if (document.visibilityState !== "hidden") timer = setInterval(count, POLL_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") return stop();
      count();
      start();
    };
    count();
    start();
    window.addEventListener("focus", count);
    window.addEventListener(CHANGED, count);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      live = false;
      stop();
      window.removeEventListener("focus", count);
      window.removeEventListener(CHANGED, count);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [api]);
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";
  // The design's styled tooltip, not the browser's native title (UX-A-004).
  return (
    <IconTip tip={label}>
    <Link
      href="/notifications"
      aria-label={label}
      className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-[4px] border border-transparent text-ac-fg-2 outline-none transition-colors hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 motion-reduce:transition-none"
    >
      <Bell aria-hidden="true" className="size-4" strokeWidth={1.75} />
      {unread > 0 && (
        <span
          data-unread-dot
          aria-hidden="true"
          className="absolute top-1.5 right-[7px] size-[7px] rounded-full bg-ac-primary shadow-[0_0_0_2px_var(--ac-header)]"
        />
      )}
    </Link>
    </IconTip>
  );
}
