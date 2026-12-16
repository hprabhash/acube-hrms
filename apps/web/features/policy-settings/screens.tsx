"use client";
// Client entry point for Admin › Policy settings (IMP-152): builds the browser API client with the
// session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { PolicySettingsPage } from "./policy-settings-page";

export function PolicySettingsScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <PolicySettingsPage api={api} timeZone={timeZone} />;
}