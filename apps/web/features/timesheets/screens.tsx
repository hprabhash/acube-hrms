"use client";
// Client entry points for timesheets; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { MyTimesheet } from "./my-timesheet";
import { TimesheetSettingsForm } from "./timesheet-settings";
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
}: {
  csrfToken: string;
  team?: boolean;
}) {
  return <TimesheetWeeks api={useApi(csrfToken)} team={team} />;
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
