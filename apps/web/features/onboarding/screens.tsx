"use client";
// Client entry points for onboarding; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { HrOnboarding } from "./hr-onboarding";
import { MyOnboarding } from "./my-onboarding";

function useApi(csrfToken?: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function HrOnboardingScreen({ csrfToken, manages, organization }: { csrfToken: string; manages: boolean; organization: string }) {
  return <HrOnboarding api={useApi(csrfToken)} manages={manages} organization={organization} />;
}

export function MyOnboardingScreen({ csrfToken, organization }: { csrfToken: string; organization: string }) {
  return <MyOnboarding api={useApi(csrfToken)} organization={organization} />;
}
