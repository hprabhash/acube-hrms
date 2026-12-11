// My profile · Overview (01-02 own view, 01-11-c1; PORT-002): the signed-in person's record.
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { currentSession } from "@/features/session/session";
import { MyProfileHeader } from "@/features/employees/profile-header";
import { MyOverviewScreen } from "@/features/employees/screens";

export const metadata: Metadata = { title: "My profile" };

export default async function MyProfilePage() {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  return (
    <>
      <AppHeader title="My profile" />
      <PageMain>
        <MyProfileHeader current="overview" name={session.user.displayName} company={session.organization.name} />
        <MyOverviewScreen csrfToken={session.csrfToken} />
      </PageMain>
    </>
  );
}
