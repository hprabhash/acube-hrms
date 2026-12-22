// My team (owner decision D-01; Z-11, KL-80): a reporting manager's current direct reports, in the
// design's Employees list scoped to the manager (Employees.dc.html). No grant is needed: the API
// answers from the reporting line on the company's date; anyone else sees an empty team.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
import { MyTeamScreen } from "@/features/team/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "My team" };

export default async function MyTeamPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="My team" />
      <PageMain>
        <PageHeader title="My team" description="The people who report to you now, and the company devices they hold. Open someone to see their leave balances and attendance." />
        <MyTeamScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
      </PageMain>
    </>
  );
}
