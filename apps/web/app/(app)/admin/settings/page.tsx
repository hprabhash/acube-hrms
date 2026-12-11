// Settings · security (15-01-c1; ORG-003).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { SecuritySettingsScreen } from "@/features/organization/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Settings" />
      <PageMain>
        <PageHeader title="Settings" description={`Security settings for ${session.organization.name}.`} />
        {can("organization.settings.view") ? (
          <SecuritySettingsScreen csrfToken={session.csrfToken} canManage={can("organization.settings.manage")} timeZone={session.organization.timezone} />
        ) : (
          <NoAccess what="settings" />
        )}
      </PageMain>
    </>
  );
}
