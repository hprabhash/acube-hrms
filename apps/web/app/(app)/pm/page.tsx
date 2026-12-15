// Project dashboard (12-04, PMDashboard.dc.html; PRJ-005; IMP-132): a week of the projects the
// caller covers, for holders of projects.master.view (all branches, or the projects they manage).
// `?week=2026-W48` opens a given week; the API checks it (this week or 52 back).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { PmDashboardScreen } from "@/features/projects/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Project dashboard" };

export default async function PmDashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can } = await pageSession();
  const { week } = await searchParams;
  return (
    <>
      <AppHeader title="Project dashboard" />
      <PageMain>
        {can("projects.master.view") ? (
          <PmDashboardScreen
            csrfToken={session.csrfToken}
            today={businessDate(session.organization.timezone)}
            week={typeof week === "string" && /^\d{4}-W\d{2}$/.test(week) ? week : undefined}
          />
        ) : (
          <>
            <PageHeader title="Project dashboard" />
            <NoAccess what="the project dashboard" />
          </>
        )}
      </PageMain>
    </>
  );
}
