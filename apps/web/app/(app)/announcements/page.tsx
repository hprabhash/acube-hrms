// Announcements, everyone's reader (HR-013; IMP-116, a project addition): the published posts
// addressed to the signed-in user, pinned first; opening one records the read. Every signed-in
// user; the API decides which posts each one sees.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { AnnouncementFeedScreen } from "@/features/announcements/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Announcements" };

export default async function AnnouncementsPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Announcements" />
      <PageMain>
        <AnnouncementFeedScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
      </PageMain>
    </>
  );
}
