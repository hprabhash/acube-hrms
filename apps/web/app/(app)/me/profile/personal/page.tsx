// My profile · Personal (Profile.dc.html self view; UX-B-021): the person's contact details, which they
// edit themselves, and what HR holds, which they ask HR to change (IMP-143).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyProfileScreen } from "@/features/employees/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Personal" };

export default async function MyPersonalPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Personal" />
      <PageMain>
        <MyProfileScreen
          csrfToken={session.csrfToken}
          section="personal"
          name={session.employee?.displayName ?? session.user.displayName}
          company={session.organization.name}
          today={businessDate(session.organization.timezone)}
        />
      </PageMain>
    </>
  );
}
