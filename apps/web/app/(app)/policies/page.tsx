// Policies, everyone's reader (IMP-177; owner decision 2026-12-16 item 27; PORT-004): the company's
// handbook and policies as PDFs, and the acknowledgement of each new version. Every signed-in user;
// the API decides what each one sees.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
import { PoliciesScreen } from "@/features/policies/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Policies" };

export default async function PoliciesPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Policies" />
      <PageMain>
        <PageHeader title="Policies" description="The employee handbook and the company's policies. Read each new version and acknowledge it." />
        <PoliciesScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
      </PageMain>
    </>
  );
}
