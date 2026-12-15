"use client";
// The sidebar with its live counts (IMP-116: unread announcements on the reader's item). The
// count only reads, so it needs no CSRF token. It is asked for only when the menu shows the item.
// A joiner's menu (IMP-122: My records › Onboarding) replaces the menu while the person's own
// onboarding is open; the session has no employee status, so it is asked of the API.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import type { MenuSection } from "@/features/shell/navigation";
import { useUnreadAnnouncements } from "@/features/announcements/unread";
import { useJoining } from "@/features/onboarding/joining";
import { AppSidebar } from "./app-sidebar";

export function LiveSidebar({ menu, joinerMenu, organization }: { menu: MenuSection[]; /** The menu while joining; none without an employee record. */ joinerMenu?: MenuSection[]; organization: string }) {
  const api = useMemo(() => createApiClient({}), []);
  const joining = useJoining(api, !!joinerMenu);
  const shown = joining && joinerMenu ? joinerMenu : menu;
  const counted = shown.some((s) => s.items.some((i) => i.count === "announcements"));
  const announcements = useUnreadAnnouncements(api, counted);
  return <AppSidebar menu={shown} organization={organization} counts={{ announcements }} />;
}
