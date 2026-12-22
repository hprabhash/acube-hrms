// Project utilisation (Z-40c2; owner decision D-24 (6); KL-96): utilisation and hours for the people on
// the projects the viewer manages, for holders of projects.master.view or .manage. The API keeps it
// to projects whose manager is the viewer's own employee record.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { ProjectUtilisationScreen } from "@/features/reports/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Project utilisation" };

export default async function ProjectUtilisationPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Project utilisation" />
      <PageMain>
        <PageHeader title="Project utilisation" description="Billable hours against available hours for the people on the projects you manage, and each project's hours." />
        {can("projects.master.view") || can("projects.master.manage") ? (
          <ProjectUtilisationScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
        ) : (
          <NoAccess what="project utilisation" />
        )}
      </PageMain>
    </>
  );
}
