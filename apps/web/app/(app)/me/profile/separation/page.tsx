// My profile · Separation (Profile.dc.html "Separation" tab; IMP-126): the signed-in person's
// resignation or separation, its steps and terms, and submitting or withdrawing a resignation.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyProfileHeader } from "@/features/employees/profile-header";
import { MySeparationScreen } from "@/features/exits/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Separation" };

export default async function MySeparationPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Separation" />
      <PageMain>
        <MyProfileHeader
          current="separation"
          name={session.employee?.displayName ?? session.user.displayName}
          company={session.organization.name}
          csrfToken={session.csrfToken}
        />
        <MySeparationScreen
          csrfToken={session.csrfToken}
          today={businessDate(session.organization.timezone)}
        />
      </PageMain>
    </>
  );
}
