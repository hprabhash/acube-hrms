// Settings · Network access (D-52, owner decision 2026-12-24; ADM-004; IMP-393): the company's IP
// allow-list for sign-in, off by default. Readable with organization.settings.view for all branches;
// org admins change it (the database allows active org admins only). The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { IpAllowlistScreen } from "@/features/organization/screens";
import { SettingsWrap } from "@/features/notifications/settings-sections";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";
import { SettingsHeader } from "@/features/policy-settings/settings-header";

export const metadata: Metadata = { title: "Network access" };

export default async function NetworkAccessRoute() {
  const { session } = await pageSession();
  const view = holdsForAllBranches(session.permissions, "organization.settings.view");
  const manage = holdsForAllBranches(session.permissions, "organization.settings.manage");
  return (
    <>
      <AppHeader title="Network access" />
      <PageMain>
        <SettingsHeader
          description={`Where people of ${session.organization.name} may sign in from.`}
          csrfToken={session.csrfToken}
          timeZone={session.organization.timezone}
          glance={manage}
          auditLog={holdsForAllBranches(session.permissions, "audit.view")}
        />
        {/* The Settings section library beside the section (UX-B-035; Settings.dc.html `st-wrap`). */}
        <SettingsWrap current={manage ? "network" : null}>
          {view ? (
            <IpAllowlistScreen csrfToken={session.csrfToken} canManage={manage} timeZone={session.organization.timezone} />
          ) : (
            <NoAccess what="the network access settings" />
          )}
        </SettingsWrap>
      </PageMain>
    </>
  );
}
