"use client";
// Client entry points for approval settings and delegations (IMP-159): build the browser API client
// with the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { ApprovalSettingsForm, MyDelegations } from "./approvals";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function ApprovalSettingsScreen({ csrfToken, canManage }: { csrfToken: string; canManage: boolean }) {
  return <ApprovalSettingsForm api={useApi(csrfToken)} canManage={canManage} />;
}

export function MyDelegationsScreen({ csrfToken, meId, today }: { csrfToken: string; meId: string; today: string }) {
  return <MyDelegations api={useApi(csrfToken)} meId={meId} today={today} />;
}
