// A project (12-01, 12-02; PRJ-002, PRJ-003, BR-PRJ-001): facts, assignments and, for
// billing holders, rates.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { ProjectDetailScreen } from "@/features/projects/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Project" };

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { session, can, canAll } = await pageSession();
  const { projectId } = await params;
  return (
    <>
      <AppHeader title="Project" />
      <PageMain>
        {can("projects.master.view") ? (
          <ProjectDetailScreen
            csrfToken={session.csrfToken}
            projectId={projectId}
            today={businessDate(session.organization.timezone)}
            canManage={can("projects.master.manage")}
            canAssign={can("projects.assignments.manage")}
            canViewRates={canAll("projects.billing.view")}
            canSetRates={canAll("projects.billing.manage")}
            canExportHours={can("timesheets.export")}
          />
        ) : (
          <NoAccess what="projects" />
        )}
      </PageMain>
    </>
  );
}
