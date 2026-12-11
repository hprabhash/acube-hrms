"use client";
// Client entry point for reports; it gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { PeopleOverview, type OverviewAccess } from "./overview";
import { Reports, type ReportId } from "./reports";

export function ReportsScreen({
  csrfToken,
  today,
  available,
}: {
  csrfToken: string;
  today: string;
  available: ReportId[];
}) {
  const api = useMemo(
    () => createApiClient({ getCsrfToken: () => csrfToken }),
    [csrfToken],
  );
  return <Reports api={api} today={today} available={available} />;
}

export function PeopleOverviewScreen({
  csrfToken,
  today,
  can,
}: {
  csrfToken: string;
  today: string;
  can: OverviewAccess;
}) {
  const api = useMemo(
    () => createApiClient({ getCsrfToken: () => csrfToken }),
    [csrfToken],
  );
  return <PeopleOverview api={api} today={today} can={can} />;
}
