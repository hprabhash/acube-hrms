// Attendance (06-02; ATT-004, ATT-005): the corrections of the people the grant covers, and
// (IMP-147) the company's shifts and attendance rules, provisional defaults (BR-ATT-001).
// Design AttendanceAdmin.dc.html L1347: Corrections | Shifts & rules; the leave policy is under Leave.
// IMP-157: Flags for HR (half-day and "Absent?" days for HR to decide), for attendance.manage.
// Z-32d (D-08): Export, a month's attendance as a private CSV file, for attendance.export.
// Z-32g1 (D-22b (5)): Overtime, the month's counted overtime.
// D-70 (UX-C-031): Corrections carries the pending count, read in the browser.
// D-82 (UX-C-032): Read policy and Download policy for the attendance policy HR linked.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AttendanceAdminTabsScreen, AttendanceExportScreen, AttendancePolicyActionsScreen, CorrectionsScreen, FlagsScreen, OvertimeScreen, ShiftsScreen } from "@/features/attendance/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Attendance" };

const TABS = [
  { id: "corrections", label: "Corrections", icon: "clock" as const },
  { id: "flags", label: "Flags for HR", icon: "flag" as const },
  { id: "overtime", label: "Overtime", icon: "timer" as const },
  { id: "shifts", label: "Shifts & rules", icon: "gear" as const },
  { id: "export", label: "Export", icon: "download" as const },
] as const;

export default async function AttendanceAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can, canAll } = await pageSession();
  const { tab: raw } = await searchParams;
  // Flags are decided with attendance.manage only.
  const tabs = TABS.filter((t) => (t.id !== "flags" || can("attendance.manage")) && (t.id !== "export" || can("attendance.export")));
  const tab = tabs.find((t) => t.id === raw)?.id ?? "corrections";
  return (
    <>
      <AppHeader title="Attendance" />
      <PageMain>
        <PageHeader
          title="Attendance"
          description="Missed check-ins and check-outs people have asked to correct, half-day and Absent? days for HR to decide, and the shifts and rules attendance is read against. Late marks are recorded only, never leave or pay."
          // Attendance.dc.html L1027-1039 (UX-C-032, D-82): Download policy, the attendance policy HR linked.
          actions={<AttendancePolicyActionsScreen csrfToken={session.csrfToken} />}
          tabs={can("attendance.view", "attendance.manage") ? <AttendanceAdminTabsScreen csrfToken={session.csrfToken} current={tab} tabs={tabs.map((t) => ({ ...t, href: `/hr/attendance?tab=${t.id}` }))} /> : undefined}
        />
        {can("attendance.view", "attendance.manage") ? (
          <>
            {tab === "flags" ? (
              <FlagsScreen csrfToken={session.csrfToken} />
            ) : tab === "overtime" ? (
              <OvertimeScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
            ) : tab === "export" ? (
              <AttendanceExportScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
            ) : tab === "shifts" ? (
              <ShiftsScreen csrfToken={session.csrfToken} canManage={canAll("attendance.manage")} canSeeBranches={can("organization.structure.view")} />
            ) : (
              <CorrectionsScreen csrfToken={session.csrfToken} />
            )}
          </>
        ) : (
          <NoAccess what="attendance" />
        )}
      </PageMain>
    </>
  );
}