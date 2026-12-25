"use client";
// Client entry points for the Organisation pages: each builds the browser API client with
// the session's CSRF token and renders its screen.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { HolidayCalendarEditor, MyHolidays } from "./holidays";
import { OrgChart } from "./org-chart";
import { SecuritySettingsForm } from "./settings-form";
import { MasterDataPanel } from "./masterdata";
import { IpAllowlistPanel } from "./ip-allowlist";
import { BranchesPanel, DepartmentsPanel, DesignationsAndGrades, type StructureTab } from "./structure";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

/** canManageAll: organization.structure.manage for every branch, which grades and the lists need
 * (KL-118); branches, departments and designations take canManage. */
export function StructureScreen({ csrfToken, tab, canManage, canManageAll, canSetShift = false, canOpenHolidays = false }: { csrfToken: string; tab: StructureTab; canManage: boolean; canManageAll: boolean; canSetShift?: boolean; canOpenHolidays?: boolean }) {
  const api = useApi(csrfToken);
  if (tab === "departments") return <DepartmentsPanel api={api} canManage={canManage} />;
  // IMP-145: "Designations & grades" shows both; "Master data" the lists.
  if (tab === "designations") return <DesignationsAndGrades api={api} canManage={canManage} canManageAll={canManageAll} />;
  if (tab === "lists") return <MasterDataPanel api={api} canManage={canManageAll} />;
  return <BranchesPanel api={api} canManage={canManage} canSetShift={canSetShift} canOpenHolidays={canOpenHolidays} />;
}

/** Organisation › Org chart (ORG-007): the reporting structure from the directory. */
export function OrgChartScreen({ csrfToken, canOpenProfiles }: { csrfToken: string; canOpenProfiles: boolean }) {
  return <OrgChart api={useApi(csrfToken)} canOpenProfiles={canOpenProfiles} />;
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

// D-52 (IMP-393): Settings › Network access, the IP allow-list for sign-in.
export function IpAllowlistScreen({ csrfToken, canManage, timeZone }: { csrfToken: string; canManage: boolean; timeZone: string }) {
  return <IpAllowlistPanel api={useApi(csrfToken)} canManage={canManage} timeZone={timeZone} />;
}
