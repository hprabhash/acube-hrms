"use client";
// Client entry points for the Organisation pages: each builds the browser API client with
// the session's CSRF token and renders its screen.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { HolidayCalendarEditor, MyHolidays } from "./holidays";
import { SecuritySettingsForm } from "./settings-form";
import { BranchesPanel, DepartmentsPanel, DesignationsPanel, type StructureTab } from "./structure";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function StructureScreen({ csrfToken, tab, canManage }: { csrfToken: string; tab: StructureTab; canManage: boolean }) {
  const api = useApi(csrfToken);
  if (tab === "departments") return <DepartmentsPanel api={api} canManage={canManage} />;
  if (tab === "designations") return <DesignationsPanel api={api} canManage={canManage} />;
  return <BranchesPanel api={api} canManage={canManage} />;
}

export function HolidayCalendarScreen({ csrfToken, year, timeZone }: { csrfToken: string; year: number; timeZone: string }) {
  return <HolidayCalendarEditor api={useApi(csrfToken)} initialYear={year} timeZone={timeZone} />;
}

export function SecuritySettingsScreen({ csrfToken, canManage, timeZone }: { csrfToken: string; canManage: boolean; timeZone: string }) {
  return <SecuritySettingsForm api={useApi(csrfToken)} canManage={canManage} timeZone={timeZone} />;
}

export function MyHolidaysScreen({ csrfToken, year, today }: { csrfToken: string; year: number; today: string }) {
  return <MyHolidays api={useApi(csrfToken)} year={year} today={today} />;
}
