// My profile · Overview (01-02 own view, 01-11-c1; PORT-002; Profile.dc.html self view): the hero that
// names the signed-in person, then the stats and panels of their own record (UX-B-019, UX-B-020).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyProfileScreen } from "@/features/employees/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "My profile" };

export default async function MyProfilePage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="My profile" />
      <PageMain>
        <MyProfileScreen
          csrfToken={session.csrfToken}
          section="overview"
          name={session.employee?.displayName ?? session.user.displayName}
          company={session.organization.name}
          today={businessDate(session.organization.timezone)}
          canViewDirectory={can("employees.directory.view")}
        />
      </PageMain>
    </>
  );
}
