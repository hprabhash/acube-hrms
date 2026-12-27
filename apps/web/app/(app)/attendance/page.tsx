// Attendance (06-01; ATT-001, ATT-003, ATT-005): check in and out, the month's days, corrections.
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain, TabLinks } from "@/components/app/kit";
import { primaryClass } from "@/components/app/classes";
import { attendanceTabs } from "@/features/attendance/attendance-tabs";
import { MyAttendanceScreen } from "@/features/attendance/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Attendance" };

export default async function AttendancePage() {
  const { session, can } = await pageSession();
  const timeZone = session.organization.timezone;
  return (
    <>
      <AppHeader title="Attendance" />
      <PageMain>
        {/* Attendance.dc.html L1004-1019 (UX-C-023, UX-C-024): Download report (D-75: the month on screen, for
            attendance.own_export holders) and Apply leave or WFH in the header, and the My attendance | My team tabs
            for those who may see their team. The screen draws the header so the export follows its month. */}
        <MyAttendanceScreen
          csrfToken={session.csrfToken}
          today={businessDate(timeZone)}
          timeZone={timeZone}
          canExport={can("attendance.own_export")}
          header={{
            title: "Attendance",
            description: "Your check-ins, hours and what each day was. Select a day to see its check-ins.",
            actions: (
              <Link href="/leave" className={primaryClass}>
                <CalendarDays aria-hidden="true" className="size-4" />
                Apply leave or WFH
              </Link>
            ),
            tabs:
              session.employee != null && (can("approvals.decide") || can("leave.manage")) ? (
                <TabLinks label="Attendance views" tabs={attendanceTabs} current="mine" />
              ) : undefined,
          }}
        />
      </PageMain>
    </>
  );
}
