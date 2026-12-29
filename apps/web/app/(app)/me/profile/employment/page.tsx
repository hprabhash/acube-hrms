// My profile · Employment (Profile.dc.html self view; UX-B-021): the person's role and work location,
// read-only; a change goes through "Request a change".
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyProfileScreen } from "@/features/employees/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Employment" };

export default async function MyEmploymentPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Employment" />
      <PageMain>
        <MyProfileScreen
          csrfToken={session.csrfToken}
          section="employment"
          name={session.employee?.displayName ?? session.user.displayName}
          company={session.organization.name}
          today={businessDate(session.organization.timezone)}
        />
      </PageMain>
    </>
  );
}
