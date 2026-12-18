"use client";
// Client entry points for Users & roles: each builds the browser API client with the
// session's CSRF token and renders its panel.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { PeoplePanel, RolesPanel } from "./users-roles";
import { SecurityRequestsPanel } from "./security-requests";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function RolesScreen({ csrfToken }: { csrfToken: string }) {
  return <RolesPanel api={useApi(csrfToken)} />;
}

export function PeopleScreen({ csrfToken, selfId }: { csrfToken: string; selfId: string }) {
  return <PeoplePanel api={useApi(csrfToken)} selfId={selfId} />;
}

export function SecurityRequestsScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  return <SecurityRequestsPanel api={useApi(csrfToken)} timeZone={timeZone} />;
}
