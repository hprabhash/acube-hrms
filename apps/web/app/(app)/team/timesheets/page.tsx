// Team timesheets (IMP-161): a manager's direct reports' timesheet weeks and the weeks the caller approves (after Codex), with late and overdue
// marks; the week's approver reopens an approved week with a reason (IMP-160). The API needs no
// permission beyond managing them (team=true); the page follows the Approvals page's code and
// needs the viewer's own employee record, as Team leave does. The design export draws no such
// page: reopening needs a place where an approver finds approved weeks (recorded in DECISIONS).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { TimesheetWeeksScreen } from "@/features/timesheets/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Team timesheets" };

export default async function TeamTimesheetsPage() {
  const { session, can } = await pageSession();
  const allowed = session.employee != null && can("approvals.decide");
  return (
    <>
      <AppHeader title="Team timesheets" />
      <PageMain>
        <PageHeader
          title="Team timesheets"
          description="Your direct reports' timesheet weeks and the weeks you approve. Weeks are decided in Approvals; an approved week can be reopened here with a reason."
        />
        {allowed ? <TimesheetWeeksScreen csrfToken={session.csrfToken} team /> : <NoAccess what="team timesheets" />}
      </PageMain>
    </>
  );
}