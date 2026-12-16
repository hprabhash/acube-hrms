// Payroll › Settings › Reimbursements (IMP-167; IMP-166 API; owner decision 2026-12-16 item 13,
// BR-CLM-001): the bill threshold, the manager-first rule and whether tax-free benefit types may be
// claimed. Changed by the payroll settings holder (all branches), read by salary readers; versioned
// and lockable through Admin › Policy settings. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { ClaimSettingsScreen } from "@/features/payroll/claim-settings";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Reimbursement settings" };

export default async function ClaimSettingsPage() {
  const { session } = await pageSession();
  const all = (code: string) => holdsForAllBranches(session.permissions, code);
  const canManage = all("payroll.settings.manage");
  const may = canManage || all("payroll.salary.manage") || all("payroll.salary.view");
  return (
    <>
      <AppHeader title="Reimbursement settings" />
      <PageMain>
        <PageHeader
          title="Reimbursements"
          description="When a claim needs an uploaded bill, who approves claims, and whether tax-free benefits can be claimed. Provisional defaults until the company confirms them."
        />
        {may ? (
          <ClaimSettingsScreen csrfToken={session.csrfToken} canManage={canManage} />
        ) : (
          <NoAccess what="reimbursement settings" />
        )}
      </PageMain>
    </>
  );
}
