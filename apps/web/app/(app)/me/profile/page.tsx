// My profile · Overview (01-02 own view, 01-11-c1; PORT-002): the signed-in person's record.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { signedInSession } from "@/features/session/session";
import { MyProfileHeader } from "@/features/employees/profile-header";
import { MyOverviewScreen } from "@/features/employees/screens";
import { businessDate } from "@/lib/page-access";

export const metadata: Metadata = { title: "My profile" };

export default async function MyProfilePage() {
  const session = await signedInSession();
  return (
    <>
      <AppHeader title="My profile" />
      <PageMain>
        <MyProfileHeader current="overview" name={session.user.displayName} company={session.organization.name} />
        <MyOverviewScreen csrfToken={session.csrfToken} today={session.employee ? businessDate(session.organization.timezone) : undefined} />
      </PageMain>
    </>
  );
}
