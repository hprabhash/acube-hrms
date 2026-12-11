"use client";
// Client entry points for the employee pages: each builds the browser API client with the
// session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { EmployeeLeave } from "@/features/leave/employee-leave";
import { EmployeeDirectory, EmployeeProfile } from "./employees";
import { MyBankAccounts, MyOverview } from "./my-profile";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function DirectoryScreen({ csrfToken, canViewRecords, canManage }: { csrfToken: string; canViewRecords: boolean; canManage: boolean }) {
  return <EmployeeDirectory api={useApi(csrfToken)} canViewRecords={canViewRecords} canManage={canManage} />;
}

export function ProfileScreen({
  csrfToken,
  canViewLeave = false,
  canManageLeave = false,
  year,
  ...rights
}: {
  csrfToken: string;
  employeeId: string;
  canManage: boolean;
  canInvite: boolean;
  canViewBank: boolean;
  canManageBank: boolean;
  canViewLeave?: boolean;
  canManageLeave?: boolean;
  year: number;
}) {
  const api = useApi(csrfToken);
  return (
    <EmployeeProfile
      api={api}
      {...rights}
      leave={
        canViewLeave
          ? (p) => <EmployeeLeave api={api} employeeId={p.id} name={p.name} year={year} canManage={canManageLeave} />
          : undefined
      }
    />
  );
}

export function MyOverviewScreen({ csrfToken }: { csrfToken: string }) {
  return <MyOverview api={useApi(csrfToken)} />;
}

export function MyBankScreen({ csrfToken }: { csrfToken: string }) {
  return <MyBankAccounts api={useApi(csrfToken)} />;
}
