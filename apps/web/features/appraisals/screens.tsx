"use client";
// The Appraisals screens with the browser's API client (IMP-183): the employee's own, the
// appraiser's, HR's cycles and one cycle, and the settings.
import { useMemo, type ReactNode } from "react";
import { createApiClient } from "@acube/api-client";
import { todayIn } from "@/features/notifications/notifications-logic";
import { AppraisalSettingsPage } from "./appraisal-settings";
import { HrAppraisalCycle, HrAppraisalCycles } from "./hr-appraisals";
import { MyAppraisals } from "./my-appraisals";
import { TeamAppraisals } from "./team-appraisals";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function MyAppraisalsScreen({ csrfToken, timeZone, tabs }: { csrfToken: string; timeZone: string; tabs?: ReactNode }) {
  return <MyAppraisals api={useApi(csrfToken)} timeZone={timeZone} tabs={tabs} />;
}

export function TeamAppraisalsScreen({ csrfToken, timeZone, tabs }: { csrfToken: string; timeZone: string; tabs?: ReactNode }) {
  const today = useMemo(() => todayIn(timeZone), [timeZone]);
  return <TeamAppraisals api={useApi(csrfToken)} today={today} tabs={tabs} />;
}

export function HrAppraisalCyclesScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  const today = useMemo(() => todayIn(timeZone), [timeZone]);
  return <HrAppraisalCycles api={useApi(csrfToken)} today={today} />;
}

export function HrAppraisalCycleScreen({
  csrfToken,
  cycleId,
  manage,
  canExport,
  timeZone,
}: {
  csrfToken: string;
  cycleId: string;
  manage: boolean;
  canExport: boolean;
  timeZone: string;
}) {
  const today = useMemo(() => todayIn(timeZone), [timeZone]);
  return <HrAppraisalCycle api={useApi(csrfToken)} cycleId={cycleId} manage={manage} canExport={canExport} today={today} />;
}

export function AppraisalSettingsScreen({ csrfToken }: { csrfToken: string }) {
  return <AppraisalSettingsPage api={useApi(csrfToken)} />;
}
