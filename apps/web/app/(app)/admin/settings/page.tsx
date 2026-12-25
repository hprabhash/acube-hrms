// Settings · security (15-01-c1; ORG-003), with the Notifications and Email templates tabs for
// all-branch organisation settings managers (IMP-136).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { SecuritySettingsScreen } from "@/features/organization/screens";
import { SETTINGS_TABS } from "@/features/notifications/settings-tabs";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Settings" />
      <PageMain>
        <PageHeader title="Settings" description={`Security settings for ${session.organization.name}.`}
          tabs={holdsForAllBranches(session.permissions, "organization.settings.manage") && <TabLinks label="Settings sections" tabs={SETTINGS_TABS} current="security" />}
        />
        {can("organization.settings.view") ? (
          <SecuritySettingsScreen csrfToken={session.csrfToken} canManage={can("organization.settings.manage")} timeZone={session.organization.timezone} />
        ) : (
          <NoAccess what="settings" />
        )}
      </PageMain>
    </>
  );
}
