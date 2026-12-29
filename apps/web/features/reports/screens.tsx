"use client";
// Client entry points for reports and saved reports; they get the session's CSRF token.
import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { createApiClient } from "@acube/api-client";
import { PeopleOverview, type OverviewAccess } from "./overview";
import { Reports, type ReportId } from "./reports";
import { SavedReportView, SavedReportsList } from "./saved-reports";
import { TeamReports } from "./team-reports";
import { ProjectUtilisation } from "./project-utilisation";

function useApi(csrfToken: string) {
  return useMemo(
    () => createApiClient({ getCsrfToken: () => csrfToken }),
    [csrfToken],
  );
}

/** Z-40c2 (D-24 (6)): a project manager's utilisation on their projects. */
export function ProjectUtilisationScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  return <ProjectUtilisation api={useApi(csrfToken)} today={today} />;
}

/** Z-40c1 (D-24 (6)): a manager's team reports. */
export function TeamReportsScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  return <TeamReports api={useApi(csrfToken)} today={today} />;
}

export function ReportsScreen({
  csrfToken,
  today,
  available,
  canExport,
}: {
  csrfToken: string;
  today: string;
  available: ReportId[];
  canExport: boolean;
}) {
  const api = useApi(csrfToken);
  return <Reports api={api} today={today} available={available} canExport={canExport} />;
}

export function SavedReportsScreen({ csrfToken }: { csrfToken: string }) {
  const api = useApi(csrfToken);
  return <SavedReportsList api={api} />;
}

export function SavedReportScreen({
  csrfToken,
  id,
  canExport,
}: {
  csrfToken: string;
  id: string;
  canExport: boolean;
}) {
  const api = useApi(csrfToken);
  const router = useRouter();
  return (
    <SavedReportView
      api={api}
      id={id}
      onDeleted={() => router.push("/reports/saved")}
      canExport={canExport}
    />
  );
}

export function PeopleOverviewScreen({
  csrfToken,
  today,
  timeZone,
  can,
  asOf,
}: {
  csrfToken: string;
  today: string;
  timeZone: string;
  can: OverviewAccess;
  asOf?: string;
}) {
  const api = useApi(csrfToken);
  return <PeopleOverview api={api} today={today} timeZone={timeZone} can={can} asOf={asOf} />;
}
