"use client";
// Client entry point for the Integrations tab (IMP-151): builds the browser API client with the
// session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { IntegrationsPage } from "./integrations-page";
import { IntegrationsTabs } from "./integrations-tabs";

export function IntegrationsScreen({ csrfToken }: { csrfToken: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <IntegrationsPage api={api} />;
}

/** The Integrations section tabs with their counts (D-70, UX-B-037). */
export function IntegrationsTabsScreen({ csrfToken, current }: { csrfToken: string; current: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <IntegrationsTabs api={api} current={current} />;
}
