"use client";
// Client entry points for the Organisation pages: each builds the browser API client with
// the session's CSRF token and renders its screen.
import { useMemo, type ReactNode } from "react";
import { createApiClient } from "@acube/api-client";
import { HolidayCalendarEditor, MyHolidays } from "./holidays";
import { SecuritySettingsForm } from "./settings-form";
import { IpAllowlistPanel } from "./ip-allowlist";
import { StructurePage, type StructurePageTab } from "./structure-page";
import type { TabLink } from "@/components/app/kit";
import { SettingsWrap } from "@/features/notifications/settings-sections";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

/** Organisation: the header card with its tabs and counts, and the open tab's panel (UX-B-024, UX-B-025). */
export function OrganisationScreen({ csrfToken, ...page }: { csrfToken: string; tab: StructurePageTab; tabs: TabLink[]; canOpenProfiles: boolean; canManage: boolean; canManageAll: boolean; canSetShift?: boolean; canOpenHolidays?: boolean }) {
  return <StructurePage api={useApi(csrfToken)} {...page} />;
}

export function HolidayCalendarScreen({ csrfToken, year, timeZone }: { csrfToken: string; year: number; timeZone: string }) {
  return <HolidayCalendarEditor api={useApi(csrfToken)} initialYear={year} timeZone={timeZone} />;
}

/** Settings › Security. The form draws the page header, with its stats (UX-B-035), and sits in the
 * Settings section library when `sections` (all-branch organisation settings managers). */
export function SecuritySettingsScreen({
  csrfToken,
  canManage,
  timeZone,
  description,
  sections,
  auditLog,
}: {
  csrfToken: string;
  canManage: boolean;
  timeZone: string;
  description: string;
  sections: boolean;
  /** The reader may open the audit log: the header links to it. */
  auditLog: boolean;
}) {
  return (
    <SecuritySettingsForm
      api={useApi(csrfToken)}
      canManage={canManage}
      timeZone={timeZone}
      header={{ title: "Settings", description, auditLog }}
      wrap={(content) => <SettingsWrap current={sections ? "security" : null}>{content}</SettingsWrap>}
    />
  );
}

/** My holidays. The list draws the page header, with "Add to my calendar" in it (UX-B-032). */
export function MyHolidaysScreen({ csrfToken, year, today, header }: { csrfToken: string; year: number; today: string; header: { title: string; description: string; actions?: ReactNode } }) {
  return <MyHolidays api={useApi(csrfToken)} year={year} today={today} header={header} />;
}

// D-52 (IMP-393): Settings › Network access, the IP allow-list for sign-in.
export function IpAllowlistScreen({ csrfToken, canManage, timeZone }: { csrfToken: string; canManage: boolean; timeZone: string }) {
  return <IpAllowlistPanel api={useApi(csrfToken)} canManage={canManage} timeZone={timeZone} />;
}
