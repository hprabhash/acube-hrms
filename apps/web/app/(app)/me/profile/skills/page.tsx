// My profile · Skills (Z-41c1, IMP-341; Profile.dc.html "Skills & certifications"): the signed-in
// person's skills, endorsed by their manager, and certifications, verified by HR.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { signedInSession } from "@/features/session/session";
import { MyProfileHeader } from "@/features/employees/profile-header";
import { MySkillsScreen } from "@/features/employees/screens";

export const metadata: Metadata = { title: "Skills" };

export default async function MySkillsPage() {
  const session = await signedInSession();
  return (
    <>
      <AppHeader title="Skills" />
      <PageMain>
        <MyProfileHeader current="skills" name={session.employee?.displayName ?? session.user.displayName} company={session.organization.name} csrfToken={session.csrfToken} />
        <MySkillsScreen csrfToken={session.csrfToken} />
      </PageMain>
    </>
  );
}
