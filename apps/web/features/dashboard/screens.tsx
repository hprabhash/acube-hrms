"use client";
// Client entry point for the dashboard; it gets the session's CSRF token for Check in.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { Dashboard, type DashboardProps } from "./dashboard";

export function DashboardScreen({
  csrfToken,
  ...rest
}: Omit<DashboardProps, "api"> & { csrfToken: string }) {
  const api = useMemo(
    () => createApiClient({ getCsrfToken: () => csrfToken }),
    [csrfToken],
  );
  return <Dashboard api={api} {...rest} />;
}
