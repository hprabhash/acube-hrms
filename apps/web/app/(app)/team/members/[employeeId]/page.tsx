// One direct report (D-01; Z-11): their card in the limited view, leave balances and month of
// attendance. The API answers 404 for anyone who is not the caller's current direct report.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { TeamMemberScreen } from "@/features/team/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Team member" };

export default async function TeamMemberPage({ params }: { params: Promise<{ employeeId: string }> }) {
  const { session } = await pageSession();
  const { employeeId } = await params;
  const timeZone = session.organization.timezone;
  return (
    <>
      <AppHeader title="Team member" />
      <PageMain>
        <TeamMemberScreen csrfToken={session.csrfToken} employeeId={employeeId} today={businessDate(timeZone)} timeZone={timeZone} />
      </PageMain>
    </>
  );
}
