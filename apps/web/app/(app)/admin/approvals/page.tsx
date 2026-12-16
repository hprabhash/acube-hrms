// Admin › Approvals (IMP-159; owner decision 2026-12-16 item 14): the working days before an approval
// reminder and before escalation to HR, and whether approvers may delegate. For an org admin or HR
// (all branches); versioned and lockable through Admin › Policy settings. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { ApprovalSettingsScreen } from "@/features/approvals/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Approval settings" };

export default async function ApprovalSettingsRoute() {
  const { session } = await pageSession();
  const may = ["organization.settings.manage", "leave.manage"].some((code) => holdsForAllBranches(session.permissions, code));
  return (
    <>
      <AppHeader title="Approval settings" />
      <PageMain>
        <PageHeader
          title="Approval settings"
          description="When an approver is reminded, when a waiting request passes to HR, and whether approvers may delegate. Provisional defaults until the company confirms them."
        />
        {may ? <ApprovalSettingsScreen csrfToken={session.csrfToken} canManage={may} /> : <NoAccess what="approval settings" />}
      </PageMain>
    </>
  );
}
