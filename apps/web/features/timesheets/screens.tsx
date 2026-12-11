"use client";
// Client entry points for timesheets; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { MyTimesheet } from "./my-timesheet";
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

export function TimesheetWeeksScreen({ csrfToken }: { csrfToken: string }) {
  return <TimesheetWeeks api={useApi(csrfToken)} />;
}
