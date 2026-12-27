"use client";
// Client entry points for Users & roles: each builds the browser API client with the
// session's CSRF token and renders its panel.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { PeoplePanel, RolesPanel, type AssignScope } from "./users-roles";
import { SecurityRequestsPanel } from "./security-requests";
import { LiveSessionsPanel } from "./live-sessions";
import { SecondAdminPanel } from "./second-admin";
import { InviteUserButton, UsersTabs } from "./users-header";
import type { TabLink } from "@/components/app/kit";

function useApi(csrfToken: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function RolesScreen({
  csrfToken,
  canEdit,
  canSeeHolders = false,
  timeZone,
}: {
  csrfToken: string;
  canEdit: boolean;
  canSeeHolders?: boolean;
  timeZone?: string;
}) {
  return <RolesPanel api={useApi(csrfToken)} canEdit={canEdit} canSeeHolders={canSeeHolders} timeZone={timeZone} />;
}

export function PeopleScreen({
  csrfToken,
  selfId,
  assignScope,
  initialUserId,
  canRecover = false,
  canManage = false,
  timeZone,
}: {
  csrfToken: string;
  selfId: string;
  assignScope: AssignScope;
  initialUserId?: string;
  canRecover?: boolean;
  canManage?: boolean;
  timeZone: string;
}) {
  return (
    <PeoplePanel
      api={useApi(csrfToken)}
      selfId={selfId}
      assignScope={assignScope}
      initialUserId={initialUserId}
      canRecover={canRecover}
      canManage={canManage}
      timeZone={timeZone}
    />
  );
}

export function SecurityRequestsScreen({ csrfToken, timeZone, grants, actions }: { csrfToken: string; timeZone: string; grants: boolean; actions: boolean }) {
  // Role changes are decided by the same holders as role grants (access.roles.assign).
  return <SecurityRequestsPanel api={useApi(csrfToken)} timeZone={timeZone} grants={grants} actions={actions} changes={grants} />;
}

export function SecondAdminScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  return <SecondAdminPanel api={useApi(csrfToken)} timeZone={timeZone} />;
}

export function LiveSessionsScreen({ csrfToken, timeZone, canManage, canSignOutAll }: { csrfToken: string; timeZone: string; canManage: boolean; canSignOutAll: boolean }) {
  return <LiveSessionsPanel api={useApi(csrfToken)} timeZone={timeZone} canManage={canManage} canSignOutAll={canSignOutAll} />;
}

/** UX-B-033: the tabs with Signed in now's live count, and the header's Invite user. */
export function UsersTabsScreen({ csrfToken, current, tabs, countSessions }: { csrfToken: string; current: string; tabs: TabLink[]; countSessions: boolean }) {
  return <UsersTabs api={useApi(csrfToken)} current={current} tabs={tabs} countSessions={countSessions} />;
}
export function InviteUserScreen({ csrfToken }: { csrfToken: string }) {
  return <InviteUserButton api={useApi(csrfToken)} />;
}
