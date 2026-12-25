// Clients & projects (12-01; PRJ-001, PRJ-002; IMP-134): projects, clients and assignments, by tab.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { directoryCan } from "@/features/projects/directory-logic";
import { ProjectsScreen } from "@/features/projects/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Clients & projects" };

const TABS = ["projects", "clients", "assignments"] as const;

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can } = await pageSession();
  const { tab: raw, q } = await searchParams;
  const canAssignments = can("projects.assignments.view");
  const tab = TABS.find((t) => t === raw && (t !== "assignments" || canAssignments)) ?? "projects";
  return (
    <>
      <AppHeader title="Clients & projects" />
      <PageMain wide>
        {can("projects.master.view") ? (
          <ProjectsScreen
            key={tab}
            csrfToken={session.csrfToken}
            tab={tab}
            today={businessDate(session.organization.timezone)}
            initialQuery={typeof q === "string" ? q.slice(0, 100) : ""}
            can={directoryCan(session.permissions)}
          />
        ) : (
          <>
            <PageHeader title="Clients & projects" />
            <NoAccess what="projects" />
          </>
        )}
      </PageMain>
    </>
  );
}
