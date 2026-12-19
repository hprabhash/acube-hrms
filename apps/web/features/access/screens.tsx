"use client";
// Client entry points for Users & roles: each builds the browser API client with the
// session's CSRF token and renders its panel.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { PeoplePanel, RolesPanel, type AssignScope } from "./users-roles";
import { SecurityRequestsPanel } from "./security-requests";
import { LiveSessionsPanel } from "./live-sessions";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function RolesScreen({ csrfToken }: { csrfToken: string }) {
  return <RolesPanel api={useApi(csrfToken)} />;
}

export function PeopleScreen({
  csrfToken,
  selfId,
  assignScope,
  initialUserId,
}: {
  csrfToken: string;
  selfId: string;
  assignScope: AssignScope;
  initialUserId?: string;
}) {
  return <PeoplePanel api={useApi(csrfToken)} selfId={selfId} assignScope={assignScope} initialUserId={initialUserId} />;
}

export function SecurityRequestsScreen({ csrfToken, timeZone, grants, actions }: { csrfToken: string; timeZone: string; grants: boolean; actions: boolean }) {
  return <SecurityRequestsPanel api={useApi(csrfToken)} timeZone={timeZone} grants={grants} actions={actions} />;
}

export function LiveSessionsScreen({ csrfToken, timeZone, canManage }: { csrfToken: string; timeZone: string; canManage: boolean }) {
  return <LiveSessionsPanel api={useApi(csrfToken)} timeZone={timeZone} canManage={canManage} />;
}
