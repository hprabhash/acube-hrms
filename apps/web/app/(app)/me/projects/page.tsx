// My projects (12-03; PRJ-004): the signed-in person's own assignments.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyProjectsScreen } from "@/features/projects/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "My projects" };

export default async function MyProjectsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="My projects" />
      <PageMain>
        {/* The header card with Log time and the figures is drawn by the screen (UX-C-039). */}
        <MyProjectsScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} canExport={can("projects.own_export")} />
      </PageMain>
    </>
  );
}
