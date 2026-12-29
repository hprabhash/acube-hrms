// Resource planner (12-05, Resources.dc.html; PRJ-006; IMP-141): a month's allocation by person,
// for holders of projects.assignments.view who manage a project (project scope) or hold it for
// all branches. `?month=2026-12` opens a month; the API checks it (12 months either way) and the
// scope (a team-only holder gets 403, shown as no access). Adjusting needs
// projects.assignments.manage; the API checks every change.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { ResourcePlannerScreen } from "@/features/projects/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Resource planner" };

export default async function ResourcePlannerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can } = await pageSession();
  const { month } = await searchParams;
  return (
    <>
      <AppHeader title="Resource planner" />
      <PageMain>
        {can("projects.assignments.view") ? (
          <ResourcePlannerScreen
            csrfToken={session.csrfToken}
            today={businessDate(session.organization.timezone)}
            month={typeof month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : undefined}
            canEdit={can("projects.assignments.manage")}
            // UX-C-043: "Request a person" for a project's manager (an employee); the API checks the project.
            canRequest={session.employee != null}
          />
        ) : (
          <>
            <PageHeader title="Resource planner" />
            <NoAccess what="the resource planner" />
          </>
        )}
      </PageMain>
    </>
  );
}