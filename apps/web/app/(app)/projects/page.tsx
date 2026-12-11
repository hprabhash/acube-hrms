// Clients & projects (12-01; PRJ-001, PRJ-002): projects and clients, by tab.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { ProjectsScreen } from "@/features/projects/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Clients & projects" };

const TABS = [
  { id: "projects", label: "Projects" },
  { id: "clients", label: "Clients" },
] as const;

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can } = await pageSession();
  const { tab: raw } = await searchParams;
  const tab = TABS.find((t) => t.id === raw)?.id ?? "projects";
  return (
    <>
      <AppHeader title="Clients & projects" />
      <PageMain>
        <PageHeader title="Clients & projects" description="Projects organise who works for which client, for how long, and whether the work is billable." />
        {can("projects.master.view") ? (
          <>
            <TabLinks label="Project sections" current={tab} tabs={TABS.map((t) => ({ ...t, href: `/projects?tab=${t.id}` }))} />
            {/* Clients need all scope: the API refuses a branch-limited grant (IMP-064). */}
            <ProjectsScreen key={tab} csrfToken={session.csrfToken} tab={tab} canManage={can("projects.master.manage")} canManageClients={can("projects.master.manage")} />
          </>
        ) : (
          <NoAccess what="projects" />
        )}
      </PageMain>
    </>
  );
}
