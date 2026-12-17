// Policies, HR's view (IMP-177; owner decision 2026-12-16 item 27; PORT-004; Handbook.dc.html): add
// documents, publish each new version as a PDF, see who has not acknowledged and remind them, and the
// acknowledgement default. policies.manage for all branches (the API's rule; it checks again).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { HrPoliciesScreen } from "@/features/policies/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Policies" };

export default async function HrPoliciesPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Policies" />
      <PageMain>
        {holdsForAllBranches(session.permissions, "policies.manage") ? (
          <HrPoliciesScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
        ) : (
          <>
            <PageHeader title="Policies" />
            <NoAccess what="managing policies" />
          </>
        )}
      </PageMain>
    </>
  );
}
