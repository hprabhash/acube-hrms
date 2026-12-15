// Notifications (01-05; NOTIF-001; IMP-136): the signed-in person's inbox by category, grouped by
// day in the company's time zone. Preferences are under My profile › Notifications.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { NotificationsScreen } from "@/features/notifications/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Notifications" />
      <PageMain>
        <NotificationsScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
      </PageMain>
    </>
  );
}
