// Team attendance (Z-32c; owner decisions D-01, D-22b (8)): a manager's direct reports' month in
// counts. The API needs no permission beyond managing them; the page follows Team leave's codes
// and needs the viewer's own employee record, since direct reports belong to an employee.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { attendanceTabs } from "@/features/attendance/attendance-tabs";
import { TeamAttendanceScreen } from "@/features/attendance/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Team attendance" };

export default async function TeamAttendancePage() {
  const { session, can } = await pageSession();
  const allowed = session.employee != null && (can("approvals.decide") || can("leave.manage"));
  return (
    <>
      <AppHeader title="Team attendance" />
      <PageMain>
        <PageHeader
          title="Team attendance"
          description="Your direct reports' days worked, leave, marks and flags for HR, month by month."
          tabs={allowed ? <TabLinks label="Attendance views" tabs={attendanceTabs} current="team" /> : undefined}
        />
        {allowed ? <TeamAttendanceScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} timeZone={session.organization.timezone} /> : <NoAccess what="team attendance" />}
      </PageMain>
    </>
  );
}
