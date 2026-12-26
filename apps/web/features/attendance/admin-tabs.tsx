"use client";
// The HR attendance tabs (UX-C-031; AttendanceAdmin.dc.html L1040, L2266): the page draws them on
// the server; this adds the pending corrections' count to Corrections once the first page of the
// pending list says how many there are (D-70). No chip while it loads, when nothing is pending, or
// when the count cannot be read: the tabs work the same without it.
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { TabLinks, type TabLink } from "@/components/app/kit";
import { pendingCorrectionsCount } from "./attendance-client";

export function AttendanceAdminTabs({ api, current, tabs }: { api: ApiClient; current: string; tabs: TabLink[] }) {
  const [pending, setPending] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    void pendingCorrectionsCount(api).then((r) => {
      if (live && r.kind === "ok" && r.data.total) setPending(r.data.total);
    });
    return () => {
      live = false;
    };
  }, [api]);
  return (
    <TabLinks
      label="Attendance sections"
      current={current}
      tabs={tabs.map((t) => (t.id === "corrections" && pending ? { ...t, count: pending } : t))}
    />
  );
}
