// Attendance (06-02; ATT-004, ATT-005): the corrections of the people the grant covers, and
// (IMP-147) the company's shifts and attendance rules, provisional defaults (BR-ATT-001).
// Design AttendanceAdmin.dc.html L1347: Corrections | Shifts & rules; the leave policy is under Leave.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { CorrectionsScreen, ShiftsScreen } from "@/features/attendance/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Attendance" };

const TABS = [
  { id: "corrections", label: "Corrections" },
  { id: "shifts", label: "Shifts & rules" },
] as const;

export default async function AttendanceAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can } = await pageSession();
  const { tab: raw } = await searchParams;
  const tab = TABS.find((t) => t.id === raw)?.id ?? "corrections";
  return (
    <>
      <AppHeader title="Attendance" />
      <PageMain>
        <PageHeader
          title="Attendance"
          description="Missed check-ins and check-outs people have asked to correct, and the shifts and rules attendance is read against. Late marks are recorded only, never leave or pay."
        />
        {can("attendance.view", "attendance.manage") ? (
          <>
            <TabLinks label="Attendance sections" current={tab} tabs={TABS.map((t) => ({ ...t, href: `/hr/attendance?tab=${t.id}` }))} />
            {tab === "shifts" ? (
              <ShiftsScreen csrfToken={session.csrfToken} canManage={can("attendance.manage")} canSeeBranches={can("organization.structure.view")} />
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