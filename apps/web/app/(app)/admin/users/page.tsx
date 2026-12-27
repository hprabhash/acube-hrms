// Users & roles (04-01 roles and permissions, 04-02 a person's access, 04-03 grant a role;
// AUTH-013, RBAC-001 to RBAC-006; role editing IMP-218), 04-04 Security requests for role grants
// (IMP-199), role changes (IMP-218) and account actions (IMP-217), Signed in now (IMP-216), and
// 04-06 Second administrator (KL-116, IMP-389) for all-branch role assigners.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { InviteUserScreen, LiveSessionsScreen, PeopleScreen, RolesScreen, SecondAdminScreen, SecurityRequestsScreen, UsersTabsScreen } from "@/features/access/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Users & roles" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can } = await pageSession();
  const { tab: raw, user: rawUser } = await searchParams;
  // The caller's own assignment scope, as the session reports access.roles.assign (KL-77).
  const assign = session.permissions.find((p) => p.code === "access.roles.assign");
  const tabs = [
    ...(can("access.roles.view") ? [{ id: "roles", label: "Roles & permissions", icon: "lock" as const }] : []),
    ...(can("users.view") ? [{ id: "people", label: "People", icon: "ucircle" as const }] : []),
    ...(can("access.roles.assign") || can("users.manage") ? [{ id: "requests", label: "Security requests", icon: "ushield" as const }] : []),
    ...(can("users.view") ? [{ id: "sessions", label: "Signed in now", icon: "users" as const }] : []),
    ...(assign?.scope === "all" ? [{ id: "second-admin", label: "Second administrator", icon: "crown" as const }] : []),
  ];
  const tab = tabs.find((t) => t.id === raw)?.id ?? tabs[0]?.id;
  const assignScope = { all: assign?.scope === "all", branchIds: assign?.branchIds ?? [] };
  // A person to open from a link (KL-76); anything but an id is ignored.
  const initialUserId = typeof rawUser === "string" && /^[0-9a-f-]{36}$/i.test(rawUser) ? rawUser : undefined;
  return (
    <>
      <AppHeader title="Users & roles" />
      <PageMain>
        <PageHeader
          title="Users & roles"
          description="Grant roles and manage sign-in. The database checks every change; this screen only shows what the server answers."
          // UX-B-033: Invite user picks a person to invite; the directory lists them, so it needs both rights.
          actions={can("employees.invitations.create") && can("employees.directory.view") ? <InviteUserScreen csrfToken={session.csrfToken} /> : undefined}
          tabs={
            tab ? (
              <UsersTabsScreen
                csrfToken={session.csrfToken}
                current={tab}
                tabs={tabs.map((t) => ({ ...t, href: `/admin/users?tab=${t.id}` }))}
                countSessions={can("users.view")}
              />
            ) : undefined
          }
        />
        {tab ? (
          <>
            {tab === "roles" ? (
              <RolesScreen
                csrfToken={session.csrfToken}
                canEdit={can("access.roles.assign")}
                canSeeHolders={can("users.view")}
                timeZone={session.organization.timezone}
              />
            ) : tab === "requests" ? (
              <SecurityRequestsScreen
                csrfToken={session.csrfToken}
                timeZone={session.organization.timezone}
                grants={can("access.roles.assign")}
                actions={can("users.manage")}
              />
            ) : tab === "second-admin" ? (
              <SecondAdminScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
            ) : tab === "sessions" ? (
              <LiveSessionsScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} canManage={can("users.manage")}
                canSignOutAll={session.permissions.some((p) => p.code === "users.manage" && p.scope === "all")}
              />
            ) : (
              <PeopleScreen
                csrfToken={session.csrfToken}
                selfId={session.user.id}
                assignScope={assignScope}
                initialUserId={initialUserId}
                canRecover={can("users.recovery.manage")}
                canManage={can("users.manage")}
                timeZone={session.organization.timezone}
              />
            )}
          </>
        ) : (
          <NoAccess what="users and roles" />
        )}
      </PageMain>
    </>
  );
}
