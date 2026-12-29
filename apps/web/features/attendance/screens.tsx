"use client";
// Client entry points for attendance; each gets the session's CSRF token.
import { useMemo, type ReactNode } from "react";
import { createApiClient } from "@acube/api-client";
import { AttendanceExport } from "./attendance-export";
import { AttendanceAdminTabs } from "./admin-tabs";
import { AttendancePolicyActions } from "./attendance-policy";
import type { TabLink } from "@/components/app/kit";
import { OvertimeReport } from "./overtime";
import { AttendanceCorrections } from "./corrections";
import { EmployeeAttendance } from "./employee-attendance";
import { AttendanceFlags } from "./flags";
import { MyAttendance } from "./my-attendance";
import { ShiftsAndRules } from "./shifts";
import { TeamAttendance } from "./team-attendance";
import { TeamOvertime } from "./team-overtime";

function useApi(csrfToken?: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

/** The HR attendance tabs with the pending corrections' count (D-70, UX-C-031). */
export function AttendanceAdminTabsScreen({ csrfToken, current, tabs }: { csrfToken: string; current: string; tabs: TabLink[] }) {
  return <AttendanceAdminTabs api={useApi(csrfToken)} current={current} tabs={tabs} />;
}

/** The attendance policy's Read policy and Download policy in a header (UX-C-032, D-82). */
export function AttendancePolicyActionsScreen({ csrfToken }: { csrfToken: string }) {
  return <AttendancePolicyActions api={useApi(csrfToken)} />;
}

export function MyAttendanceScreen({
  csrfToken,
  today,
  timeZone,
  header,
  canExport = false,
}: {
  csrfToken: string;
  today: string;
  timeZone: string;
  header?: { title: string; description?: ReactNode; actions?: ReactNode; tabs?: ReactNode };
  canExport?: boolean;
}) {
  return <MyAttendance api={useApi(csrfToken)} today={today} timeZone={timeZone} header={header} canExport={canExport} />;
}

export function CorrectionsScreen({ csrfToken }: { csrfToken: string }) {
  return <AttendanceCorrections api={useApi(csrfToken)} />;
}

/** Flags for HR (IMP-157): attendance.manage only. */
export function FlagsScreen({ csrfToken }: { csrfToken: string }) {
  return <AttendanceFlags api={useApi(csrfToken)} />;
}

/** The month's counted overtime (Z-32g1; D-22b (5)): attendance.view or attendance.manage. */
export function OvertimeScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  return <OvertimeReport api={useApi(csrfToken)} today={today} />;
}

/** A month's attendance as a private CSV file (Z-32d; D-08): attendance.export. */
export function AttendanceExportScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  return <AttendanceExport api={useApi(csrfToken)} today={today} />;
}

/** A manager's direct reports' month (Z-32c; D-01, D-22b (8)), and their overtime to approve (Z-32g2). */
export function TeamAttendanceScreen({ csrfToken, today, timeZone }: { csrfToken: string; today: string; timeZone?: string }) {
  const api = useApi(csrfToken);
  return (
    <div className="grid gap-6">
      <TeamAttendance api={api} today={today} timeZone={timeZone} />
      <TeamOvertime api={api} today={today} />
    </div>
  );
}

export function ShiftsScreen({ csrfToken, canManage, canSeeBranches }: { csrfToken: string; canManage: boolean; canSeeBranches: boolean }) {
  return <ShiftsAndRules api={useApi(csrfToken)} canManage={canManage} canSeeBranches={canSeeBranches} />;
}

export { EmployeeAttendance };
