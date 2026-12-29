// Settings · Notifications (IMP-136; Settings.dc.html L2153-2160): the company's email switch per
// category and the outgoing email's real state. All-branch organization.settings.manage only; the
// API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { NotificationSettingsScreen } from "@/features/notifications/screens";
import { SettingsWrap } from "@/features/notifications/settings-sections";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";
import { SettingsHeader } from "@/features/policy-settings/settings-header";

export const metadata: Metadata = { title: "Notification settings" };

export default async function NotificationSettingsPage() {
  const { session } = await pageSession();
  const manages = holdsForAllBranches(session.permissions, "organization.settings.manage");
  return (
    <>
      <AppHeader title="Notifications" />
      <PageMain>
        <SettingsHeader
          description={`What people at ${session.organization.name} are told, and how.`}
          csrfToken={session.csrfToken}
          timeZone={session.organization.timezone}
          glance={manages}
          auditLog={holdsForAllBranches(session.permissions, "audit.view")}
        />
        {/* The Settings section library beside the section (UX-B-035; Settings.dc.html `st-wrap`). */}
        <SettingsWrap current={manages ? "notifications" : null}>
          {manages ? (
            <>
              <NotificationSettingsScreen csrfToken={session.csrfToken} />
            </>
          ) : (
            <NoAccess what="notification settings" />
          )}
        </SettingsWrap>
      </PageMain>
    </>
  );
}
