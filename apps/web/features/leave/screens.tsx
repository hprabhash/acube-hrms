"use client";
// Client entry points for leave and approvals; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { ApprovalsInbox } from "./approvals";
import { EmployeeLeave } from "./employee-leave";
import { EncashmentRequests } from "./encashment";
import { LeavePolicy } from "./leave-policy";
import { LeavePolicySettings } from "./leave-policy-settings";
import { MyLeave } from "./my-leave";
import { OpeningLeaveImport } from "./opening-import";
import { TeamLeave } from "./team-leave";

function useApi(csrfToken?: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function MyLeaveScreen({ csrfToken, today, timeZone, startApplying }: { csrfToken: string; today: string; timeZone?: string; startApplying?: boolean }) {
  return <MyLeave api={useApi(csrfToken)} today={today} timeZone={timeZone} startApplying={startApplying} />;
}

export function ApprovalsScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  return <ApprovalsInbox api={useApi(csrfToken)} timeZone={timeZone} />;
}

export function OpeningLeaveImportScreen({ csrfToken }: { csrfToken: string }) {
  return <OpeningLeaveImport api={useApi(csrfToken)} />;
}

export function LeavePolicyScreen({ csrfToken, canManage }: { csrfToken: string; canManage: boolean }) {
  return <LeavePolicy api={useApi(csrfToken)} canManage={canManage} />;
}

export function LeavePolicySettingsScreen({ csrfToken, canManage, thisYear }: { csrfToken: string; canManage: boolean; thisYear: number }) {
  return <LeavePolicySettings api={useApi(csrfToken)} canManage={canManage} thisYear={thisYear} />;
}

export { EmployeeLeave };

export function EncashmentRequestsScreen({ csrfToken }: { csrfToken: string }) {
  return <EncashmentRequests api={useApi(csrfToken)} />;
}

export function TeamLeaveScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <TeamLeave api={api} today={today} />;
}
