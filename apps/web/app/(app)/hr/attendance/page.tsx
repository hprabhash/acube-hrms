// Attendance corrections (06-02; ATT-005): the corrections of the people the grant covers.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { CorrectionsScreen } from "@/features/attendance/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Attendance corrections" };

export default async function AttendanceCorrectionsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Attendance corrections" />
      <PageMain>
        <PageHeader
          title="Attendance corrections"
          description="Missed check-ins and check-outs people have asked to correct. Shifts, grace periods and late marks wait for the attendance policy."
        />
        {can("attendance.view", "attendance.manage") ? <CorrectionsScreen csrfToken={session.csrfToken} /> : <NoAccess what="attendance corrections" />}
      </PageMain>
    </>
  );
}
