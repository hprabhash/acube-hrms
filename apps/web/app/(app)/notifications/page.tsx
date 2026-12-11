// Notifications (01-05; NOTIF-001, NOTIF-003): the signed-in person's inbox and preferences.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
import { NotificationsScreen } from "@/features/activity/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Notifications" />
      <PageMain>
        <PageHeader title="Notifications" description="Updates that need you or concern you." />
        <NotificationsScreen csrfToken={session.csrfToken} />
      </PageMain>
    </>
  );
}
