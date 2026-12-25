// Settings · Network access (D-52, owner decision 2026-12-24; ADM-004; IMP-393): the company's IP
// allow-list for sign-in, off by default. Readable with organization.settings.view for all branches;
// org admins change it (the database allows active org admins only). The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { IpAllowlistScreen } from "@/features/organization/screens";
import { SETTINGS_TABS } from "@/features/notifications/settings-tabs";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Network access" };

export default async function NetworkAccessRoute() {
  const { session } = await pageSession();
  const view = holdsForAllBranches(session.permissions, "organization.settings.view");
  const manage = holdsForAllBranches(session.permissions, "organization.settings.manage");
  return (
    <>
      <AppHeader title="Network access" />
      <PageMain>
        <PageHeader title="Settings" description={`Where people of ${session.organization.name} may sign in from.`}
          tabs={manage && <TabLinks label="Settings sections" tabs={SETTINGS_TABS} current="network" />}
        />
        {view ? (
          <IpAllowlistScreen csrfToken={session.csrfToken} canManage={manage} timeZone={session.organization.timezone} />
        ) : (
          <NoAccess what="the network access settings" />
        )}
      </PageMain>
    </>
  );
}
