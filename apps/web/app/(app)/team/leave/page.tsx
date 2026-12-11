// Team leave (IMP-073): a manager's direct reports away today and coming up. The API needs no
// permission beyond managing them; the page follows the Approvals page's codes (DEFAULT) and
// needs the viewer's own employee record, since direct reports belong to an employee.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { TeamLeaveScreen } from "@/features/leave/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Team leave" };

export default async function TeamLeavePage() {
  const { session, can } = await pageSession();
  const allowed = session.employee != null && (can("approvals.decide") || can("leave.manage"));
  return (
    <>
      <AppHeader title="Team leave" />
      <PageMain>
        <PageHeader
          title="Team leave"
          description="Your direct reports away today and with leave coming up in the next 60 days. A month calendar is not built yet."
        />
        {allowed ? (
          <TeamLeaveScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
        ) : (
          <NoAccess what="team leave" />
        )}
      </PageMain>
    </>
  );
}
