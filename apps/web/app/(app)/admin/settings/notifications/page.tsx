// Settings · Notifications (IMP-136; Settings.dc.html L2153-2160): the company's email switch per
// category and the outgoing email's real state. All-branch organization.settings.manage only; the
// API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { NotificationSettingsScreen } from "@/features/notifications/screens";
import { SETTINGS_TABS } from "@/features/notifications/settings-tabs";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Notification settings" };

export default async function NotificationSettingsPage() {
  const { session } = await pageSession();
  const manages = holdsForAllBranches(session.permissions, "organization.settings.manage");
  return (
    <>
      <AppHeader title="Notifications" />
      <PageMain>
        <PageHeader title="Settings" description={`What people at ${session.organization.name} are told, and how.`}
          tabs={manages ? <TabLinks label="Settings sections" tabs={SETTINGS_TABS} current="notifications" /> : undefined}
        />
        {manages ? (
          <>
            <NotificationSettingsScreen csrfToken={session.csrfToken} />
          </>
        ) : (
          <NoAccess what="notification settings" />
        )}
      </PageMain>
    </>
  );
}
