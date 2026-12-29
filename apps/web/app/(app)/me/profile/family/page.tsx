// My profile · Family (Z-22c, IMP-251; Profile.dc.html "Family"): the signed-in person's family
// members and their EPF, gratuity and group insurance nominees, filed for HR to verify.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { signedInSession } from "@/features/session/session";
import { MyProfileHeader } from "@/features/employees/profile-header";
import { MyFamilyScreen } from "@/features/employees/screens";

export const metadata: Metadata = { title: "Family" };

export default async function MyFamilyPage() {
  const session = await signedInSession();
  return (
    <>
      <AppHeader title="Family" />
      <PageMain>
        <MyProfileHeader current="family" name={session.employee?.displayName ?? session.user.displayName} company={session.organization.name} csrfToken={session.csrfToken} />
        <MyFamilyScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
      </PageMain>
    </>
  );
}
