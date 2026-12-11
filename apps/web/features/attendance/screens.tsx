"use client";
// Client entry points for attendance; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { AttendanceCorrections } from "./corrections";
import { EmployeeAttendance } from "./employee-attendance";
import { MyAttendance } from "./my-attendance";

function useApi(csrfToken?: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function MyAttendanceScreen({ csrfToken, today, timeZone }: { csrfToken: string; today: string; timeZone: string }) {
  return <MyAttendance api={useApi(csrfToken)} today={today} timeZone={timeZone} />;
}

export function CorrectionsScreen({ csrfToken }: { csrfToken: string }) {
  return <AttendanceCorrections api={useApi(csrfToken)} />;
}

export { EmployeeAttendance };
