// My profile · Security (01-11-c1): sessions, trusted browsers, password and
// two-step verification for the signed-in user. The layout guarantees a
// session; the screen loads its lists from the API in the browser.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { signedInSession } from "@/features/session/session";
import { SecurityPageClient } from "@/features/security/security-page-client";
import { doneNotice } from "@/features/security/done-notice";
import { MyProfileHeader } from "@/features/employees/profile-header";

export const metadata: Metadata = { title: "Security" };

export default async function SecurityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await signedInSession();
  const { done, google } = await searchParams;
  return (
    <>
      <AppHeader title="Security" />
      <main className="mx-auto grid w-full max-w-[1280px] gap-6 p-6 max-md:p-4">
        <MyProfileHeader current="security" name={session.employee?.displayName ?? session.user.displayName} company={session.organization.name} csrfToken={session.csrfToken} />
        <SecurityPageClient
          csrfToken={session.csrfToken}
          timeZone={session.organization.timezone}
          twoStepEnabled={session.twoStepEnabled}
          notice={doneNotice(typeof done === "string" ? done : undefined)}
          googleReturned={google === "linked" || google === "error" ? google : undefined}
        />
      </main>
    </>
  );
}
