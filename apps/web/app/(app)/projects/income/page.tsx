// Project income (Z-36; owner decision D-26 (8)): income from timesheet hours by client, project
// and month, with export; for all-branch billing viewers.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { directoryCan } from "@/features/projects/directory-logic";
import { IncomeScreen } from "@/features/projects/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Project income" };

export default async function ProjectIncomePage() {
  const { session, can } = await pageSession();
  const d = directoryCan(session.permissions);
  return (
    <>
      <AppHeader title="Clients & projects" />
      <PageMain>
        <PageHeader title="Project income" />
        {can("projects.master.view") && d.viewIncome ? (
          <>
            <TabLinks
              label="Project sections"
              current="income"
              tabs={[
                { id: "projects", label: "Projects", href: "/projects?tab=projects" },
                { id: "clients", label: "Clients", href: "/projects?tab=clients" },
                ...(d.viewAssignments ? [{ id: "assignments", label: "Assignments", href: "/projects?tab=assignments" }] : []),
                { id: "income", label: "Income", href: "/projects/income" },
                ...(d.manageClients ? [{ id: "settings", label: "Settings", href: "/projects/settings" }] : []),
              ]}
            />
            <IncomeScreen
              csrfToken={session.csrfToken}
              today={businessDate(session.organization.timezone)}
              canExport={can("reports.export") && can("reports.view")}
            />
          </>
        ) : (
          <NoAccess what="project income" />
        )}
      </PageMain>
    </>
  );
}
