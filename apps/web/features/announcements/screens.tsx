"use client";
// Client entry points for announcements; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { AnnouncementFeed } from "./feed";
import { HrAnnouncements } from "./hr-announcements";

function useApi(csrfToken?: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function HrAnnouncementsScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  return <HrAnnouncements api={useApi(csrfToken)} timeZone={timeZone} />;
}

export function AnnouncementFeedScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  return <AnnouncementFeed api={useApi(csrfToken)} timeZone={timeZone} />;
}
