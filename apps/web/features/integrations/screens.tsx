"use client";
// Client entry point for the Integrations tab (IMP-151): builds the browser API client with the
// session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { IntegrationsPage } from "./integrations-page";

export function IntegrationsScreen({ csrfToken }: { csrfToken: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <IntegrationsPage api={api} />;
}