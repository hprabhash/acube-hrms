// My profile · Education (HR-016, IMP-383; Profile.dc.html "Education"): the signed-in person's
// education and previous employment, kept by HR; "Ask HR to change" files a help desk ticket.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { signedInSession } from "@/features/session/session";
import { MyProfileHeader } from "@/features/employees/profile-header";
import { MyEducationScreen } from "@/features/employees/screens";

export const metadata: Metadata = { title: "Education" };

export default async function MyEducationPage() {
  const session = await signedInSession();
  return (
    <>
      <AppHeader title="Education" />
      <PageMain>
        <MyProfileHeader current="education" name={session.employee?.displayName ?? session.user.displayName} company={session.organization.name} csrfToken={session.csrfToken} />
        <MyEducationScreen csrfToken={session.csrfToken} />
      </PageMain>
    </>
  );
}
