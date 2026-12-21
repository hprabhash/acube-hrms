"use client";
// Client entry points for the exits pages (IMP-126); each builds the API client with the
// session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { ExitSettingsView } from "./exit-settings";
import { FormerRecords } from "./former-records";
import { HrExits } from "./hr-exits";
import { MySeparation } from "./my-separation";

function useApi(csrfToken: string) {
  return useMemo(
    () => createApiClient({ getCsrfToken: () => csrfToken }),
    [csrfToken],
  );
}

export function HrExitsScreen({
  csrfToken,
  manages,
  timeZone,
  openId,
}: {
  csrfToken: string;
  manages: boolean;
  timeZone: string;
  openId?: string;
}) {
  return (
    <HrExits
      api={useApi(csrfToken)}
      manages={manages}
      timeZone={timeZone}
      openId={openId}
    />
  );
}

export function ExitSettingsScreen({
  csrfToken,
  manages,
}: {
  csrfToken: string;
  manages: boolean;
}) {
  return <ExitSettingsView api={useApi(csrfToken)} manages={manages} />;
}

export function MySeparationScreen({
  csrfToken,
  today,
}: {
  csrfToken: string;
  today: string;
}) {
  return <MySeparation api={useApi(csrfToken)} today={today} />;
}

/** A former employee's landing page (Z-27f). */
export function FormerRecordsScreen({ csrfToken, lastDay }: { csrfToken: string; lastDay: string }) {
  return <FormerRecords api={useApi(csrfToken)} lastDay={lastDay} />;
}
