// My profile · Bank & IDs (01-11-c1; HR-009): the signed-in person's bank accounts, masked.
// Statutory identifiers arrive with the payroll slices (KL-82).
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { currentSession } from "@/features/session/session";
import { MyProfileHeader } from "@/features/employees/profile-header";
import { MyBankScreen } from "@/features/employees/screens";

export const metadata: Metadata = { title: "Bank & IDs" };

export default async function MyBankPage() {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  return (
    <>
      <AppHeader title="Bank & IDs" />
      <PageMain>
        <MyProfileHeader current="bank" name={session.user.displayName} company={session.organization.name} />
        <MyBankScreen csrfToken={session.csrfToken} />
      </PageMain>
    </>
  );
}
