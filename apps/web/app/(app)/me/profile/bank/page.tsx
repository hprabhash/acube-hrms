// My profile · Bank & IDs (01-11-c1; HR-009): the signed-in person's bank accounts, masked.
// Statutory identifiers arrive with the payroll slices (KL-82). Bank account and PAN change
// requests, sent for approval, with their history (IMP-143; HR-008). The Aadhaar last 4 digits with
// consent to the notice (IMP-171; F6).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { signedInSession } from "@/features/session/session";
import { MyProfileHeader } from "@/features/employees/profile-header";
import { MyBankScreen } from "@/features/employees/screens";

export const metadata: Metadata = { title: "Bank & IDs" };

export default async function MyBankPage() {
  const session = await signedInSession();
  return (
    <>
      <AppHeader title="Bank & IDs" />
      <PageMain>
        <MyProfileHeader current="bank" name={session.employee?.displayName ?? session.user.displayName} company={session.organization.name} csrfToken={session.csrfToken} />
        <MyBankScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
      </PageMain>
    </>
  );
}
