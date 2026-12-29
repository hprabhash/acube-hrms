// Approvals inbox (05-01; APR-001, APR-002): requests waiting for the signed-in person, with the
// delegated and escalated ones and the approver's delegations (IMP-159).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { MyDelegationsScreen } from "@/features/approvals/screens";
import { ApprovalsScreen } from "@/features/leave/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Approvals" };

export default async function ApprovalsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Approvals" />
      <PageMain>
        {/* The header card with the request-type tabs is drawn by the inbox (UX-C-018). */}
        {can("approvals.decide") || can("leave.manage") ? (
          <>
            <ApprovalsScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
            <MyDelegationsScreen csrfToken={session.csrfToken} meId={session.user.id} today={businessDate(session.organization.timezone)} />
          </>
        ) : (
          <>
            <PageHeader title="Approvals" description="Requests waiting for your decision. Rejecting needs a reason, which the person sees." />
            <NoAccess what="approvals" />
          </>
        )}
      </PageMain>
    </>
  );
}
