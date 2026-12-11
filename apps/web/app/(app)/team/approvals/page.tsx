// Approvals inbox (05-01; APR-001, APR-002): requests waiting for the signed-in person.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { ApprovalsScreen } from "@/features/leave/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Approvals" };

export default async function ApprovalsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Approvals" />
      <PageMain>
        <PageHeader title="Approvals" description="Requests waiting for your decision. Rejecting needs a reason, which the person sees." />
        {can("approvals.decide") || can("leave.manage") ? (
          <ApprovalsScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
        ) : (
          <NoAccess what="approvals" />
        )}
      </PageMain>
    </>
  );
}
