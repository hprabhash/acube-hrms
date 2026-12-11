// Attendance (06-01; ATT-001, ATT-003, ATT-005): check in and out, the month's days, corrections.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
import { MyAttendanceScreen } from "@/features/attendance/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Attendance" };

export default async function AttendancePage() {
  const { session } = await pageSession();
  const timeZone = session.organization.timezone;
  return (
    <>
      <AppHeader title="Attendance" />
      <PageMain>
        <PageHeader title="Attendance" description="Your check-ins, hours and what each day was. Select a day to see its check-ins." />
        <MyAttendanceScreen csrfToken={session.csrfToken} today={businessDate(timeZone)} timeZone={timeZone} />
      </PageMain>
    </>
  );
}
