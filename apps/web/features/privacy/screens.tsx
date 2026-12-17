"use client";
// The data retention and erasure screens with the browser's API client (IMP-186).
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { ErasurePage } from "./erasure";
import { RetentionSettingsPage } from "./retention-settings";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function RetentionSettingsScreen({ csrfToken, canManage }: { csrfToken: string; canManage: boolean }) {
  return <RetentionSettingsPage api={useApi(csrfToken)} canManage={canManage} />;
}

export function ErasureScreen({ csrfToken }: { csrfToken: string }) {
  return <ErasurePage api={useApi(csrfToken)} />;
}
