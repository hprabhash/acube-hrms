"use client";
// The Policies screens with the browser's API client (IMP-177): everyone's reader and HR's view.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { todayIn } from "@/features/notifications/notifications-logic";
import { HrPolicies } from "./hr-policies";
import { PoliciesReader } from "./policies-reader";

export function PoliciesScreen({ csrfToken, timeZone, openDocument }: { csrfToken: string; timeZone: string; openDocument?: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <PoliciesReader api={api} timeZone={timeZone} openDocument={openDocument} />;
}

export function HrPoliciesScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  const today = useMemo(() => todayIn(timeZone), [timeZone]);
  return <HrPolicies api={api} timeZone={timeZone} today={today} />;
}
