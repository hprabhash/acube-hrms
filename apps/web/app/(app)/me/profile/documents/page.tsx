// My profile · Documents (Profile.dc.html "Documents" tab; IMP-120): the signed-in person's
// documents with their review status, and uploads of their own, pending review by HR.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { signedInSession } from "@/features/session/session";
import { MyProfileHeader } from "@/features/employees/profile-header";
import { MyDocumentsScreen } from "@/features/employees/screens";

export const metadata: Metadata = { title: "Documents" };

export default async function MyDocumentsPage() {
  const session = await signedInSession();
  return (
    <>
      <AppHeader title="Documents" />
      <PageMain>
        <MyProfileHeader current="documents" name={session.employee?.displayName ?? session.user.displayName} company={session.organization.name} csrfToken={session.csrfToken} />
        <MyDocumentsScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
      </PageMain>
    </>
  );
}