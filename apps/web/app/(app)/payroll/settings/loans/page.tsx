// Payroll › Settings › Loans and advances (IMP-165; IMP-164 API; owner decision 2026-12-16 item 12,
// BR-LOAN-001): which products employees may request and their values. Changed by the payroll
// settings holder (all branches), read by salary readers; versioned and lockable through Admin ›
// Policy settings. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { LoanSettingsScreen } from "@/features/payroll/loan-settings";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Loan and advance settings" };

export default async function LoanSettingsPage() {
  const { session } = await pageSession();
  const all = (code: string) => holdsForAllBranches(session.permissions, code);
  const canManage = all("payroll.settings.manage");
  const may = canManage || all("payroll.salary.manage") || all("payroll.salary.view");
  return (
    <>
      <AppHeader title="Loan and advance settings" />
      <PageMain>
        <PageHeader
          title="Loans and advances"
          description="Which loans and advances employees can ask for, with their limits, recovery and interest. Provisional defaults until the company confirms them."
        />
        {may ? <LoanSettingsScreen csrfToken={session.csrfToken} canManage={canManage} /> : <NoAccess what="loan settings" />}
      </PageMain>
    </>
  );
}
