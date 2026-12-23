// Projects › Settings (Z-52c; KL-121; IMP-371): the project manager dashboard's capacity, bands and
// approval wait, and the resource planner's thresholds. Read by projects.master.view holders (the
// planner card also needs projects.assignments.view); changed by all-branch holders of
// projects.master.manage. Versioned and lockable in Admin › Policy settings. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { directoryCan } from "@/features/projects/directory-logic";
import { ProjectSettingsScreen } from "@/features/projects/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Project settings" };

export default async function ProjectSettingsPage() {
  const { session, can } = await pageSession();
  const d = directoryCan(session.permissions);
  return (
    <>
      <AppHeader title="Clients & projects" />
      <PageMain>
        <PageHeader
          title="Project settings"
          description="What the project manager dashboard and the resource planner count and flag. Provisional defaults until the company confirms them."
        />
        {can("projects.master.view") ? (
          <>
            <TabLinks
              label="Project sections"
              current="settings"
              tabs={[
                { id: "projects", label: "Projects", href: "/projects?tab=projects" },
                { id: "clients", label: "Clients", href: "/projects?tab=clients" },
                ...(d.viewAssignments ? [{ id: "assignments", label: "Assignments", href: "/projects?tab=assignments" }] : []),
                ...(d.viewIncome ? [{ id: "income", label: "Income", href: "/projects/income" }] : []),
                { id: "settings", label: "Settings", href: "/projects/settings" },
              ]}
            />
            <ProjectSettingsScreen
              csrfToken={session.csrfToken}
              canManage={holdsForAllBranches(session.permissions, "projects.master.manage")}
              canViewPlanner={can("projects.assignments.view")}
            />
          </>
        ) : (
          <NoAccess what="project settings" />
        )}
      </PageMain>
    </>
  );
}
