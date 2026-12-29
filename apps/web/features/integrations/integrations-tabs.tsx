"use client";
// The Integrations section tabs (UX-B-037; Integrations.dc.html L2294) with their counts (D-70): how
// many integrations are listed and how many email templates there are, once each list is read. A
// list that cannot be read leaves its tab without a chip; Email sending has none in the design.
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { TabLinks } from "@/components/app/kit";
import { INTEGRATIONS_TABS } from "@/features/notifications/settings-tabs";
import { getSettings } from "@/features/notifications/notifications-client";
import { listIntegrations } from "./integrations-client";

export function IntegrationsTabs({ api, current }: { api: ApiClient; current: string }) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    let live = true;
    void listIntegrations(api).then((r) => {
      if (live && r.kind === "ok" && r.data.data.length) setCounts((c) => ({ ...c, integrations: r.data.data.length }));
    });
    void getSettings(api).then((r) => {
      if (live && r.kind === "ok" && r.data.templates.length) setCounts((c) => ({ ...c, "email-templates": r.data.templates.length }));
    });
    return () => {
      live = false;
    };
  }, [api]);
  return <TabLinks label="Integrations sections" current={current} tabs={INTEGRATIONS_TABS.map((t) => (counts[t.id] ? { ...t, count: counts[t.id] } : t))} />;
}
