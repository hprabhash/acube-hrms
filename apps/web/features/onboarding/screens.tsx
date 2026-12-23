"use client";
// Client entry points for onboarding; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { HrOnboarding } from "./hr-onboarding";
import { MyOnboarding } from "./my-onboarding";
import { OnboardingSettingsView } from "./onboarding-settings";

function useApi(csrfToken?: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function HrOnboardingScreen({ csrfToken, manages, organization, canSettings }: { csrfToken: string; manages: boolean; organization: string; canSettings: boolean }) {
  return <HrOnboarding api={useApi(csrfToken)} manages={manages} organization={organization} canSettings={canSettings} />;
}

export function OnboardingSettingsScreen({ csrfToken }: { csrfToken: string }) {
  return <OnboardingSettingsView api={useApi(csrfToken)} manages />;
}

export function MyOnboardingScreen({ csrfToken, organization }: { csrfToken: string; organization: string }) {
  return <MyOnboarding api={useApi(csrfToken)} organization={organization} />;
}
