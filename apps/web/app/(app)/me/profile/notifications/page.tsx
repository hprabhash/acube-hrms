// My profile · Notifications (NOTIF-003; IMP-136): in-app is always on; email per category; the
// mandatory emails are shown locked. The design links "Preferences" here (Notifications.dc.html L2045).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyProfileHeader } from "@/features/employees/profile-header";
import { NotificationPreferencesScreen } from "@/features/notifications/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Notification preferences" };

export default async function MyNotificationPreferencesPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Notifications" />
      <PageMain>
        <MyProfileHeader current="notifications" name={session.employee?.displayName ?? session.user.displayName} company={session.organization.name} csrfToken={session.csrfToken} />
        <NotificationPreferencesScreen csrfToken={session.csrfToken} />
      </PageMain>
    </>
  );
}
