"use client";
// The sidebar with its live counts (IMP-116: unread announcements on the reader's item). The
// count only reads, so it needs no CSRF token. It is asked for only when the menu shows the item.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import type { MenuSection } from "@/features/shell/navigation";
import { useUnreadAnnouncements } from "@/features/announcements/unread";
import { AppSidebar } from "./app-sidebar";

export function LiveSidebar({ menu, organization }: { menu: MenuSection[]; organization: string }) {
  const api = useMemo(() => createApiClient({}), []);
  const counted = menu.some((s) => s.items.some((i) => i.count === "announcements"));
  const announcements = useUnreadAnnouncements(api, counted);
  return <AppSidebar menu={menu} organization={organization} counts={{ announcements }} />;
}
