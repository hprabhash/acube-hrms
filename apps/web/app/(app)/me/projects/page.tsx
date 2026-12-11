// My projects (12-03; PRJ-004): the signed-in person's own assignments.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
import { MyProjectsScreen } from "@/features/projects/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "My projects" };

export default async function MyProjectsPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="My projects" />
      <PageMain>
        <PageHeader title="My projects" description="The projects you work on now, and everything you have worked on." />
        <MyProjectsScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
      </PageMain>
    </>
  );
}
