// Announcements, HR's view (HR-013; IMP-116; Announcements.dc.html): write, schedule, publish,
// pin, archive and restore posts and see read counts. announcements.manage (the API's rule).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { HrAnnouncementsScreen } from "@/features/announcements/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Announcements" };

export default async function HrAnnouncementsPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Announcements" />
      <PageMain>
        {canAll("announcements.manage") ? (
          <HrAnnouncementsScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
        ) : (
          <>
            <PageHeader title="Announcements" />
            <NoAccess what="managing announcements" />
          </>
        )}
      </PageMain>
    </>
  );
}
