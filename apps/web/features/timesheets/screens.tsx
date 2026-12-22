"use client";
// Client entry points for timesheets; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { MyTimesheet } from "./my-timesheet";
import { TimesheetSettingsForm } from "./timesheet-settings";
import { TimesheetExport } from "./timesheet-export";
import { TimesheetWeeks } from "./timesheet-weeks";

function useApi(csrfToken?: string) {
  return useMemo(
    () => createApiClient({ getCsrfToken: () => csrfToken }),
    [csrfToken],
  );
}

export function MyTimesheetScreen({
  csrfToken,
  today,
  week,
  timeZone,
}: {
  csrfToken: string;
  today: string;
  week?: string;
  timeZone: string;
}) {
  return (
    <MyTimesheet
      api={useApi(csrfToken)}
      today={today}
      week={week}
      timeZone={timeZone}
    />
  );
}

export function TimesheetWeeksScreen({
  csrfToken,
  team = false,
  today,
  canExport = false,
}: {
  csrfToken: string;
  team?: boolean;
  today?: string;
  /** Z-34c (D-23 (5), D-08): the caller holds timesheets.export. */
  canExport?: boolean;
}) {
  const api = useApi(csrfToken);
  return (
    <div className="grid gap-6">
      {canExport && today && <TimesheetExport api={api} today={today} />}
      <TimesheetWeeks api={api} team={team} />
    </div>
  );
}

export function TimesheetSettingsScreen({
  csrfToken,
  canManage,
}: {
  csrfToken: string;
  canManage: boolean;
}) {
  return <TimesheetSettingsForm api={useApi(csrfToken)} canManage={canManage} />;
}
