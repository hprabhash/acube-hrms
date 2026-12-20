// Payroll › Settings › Statutory outputs (IMP-179; IMP-178 API; owner decision 2026-12-16 item 25 and
// F5): the ECR's NCP-day rounding and each output's format with its source, provisional. Changed by
// the payroll settings holder (all branches), read by run readers; versioned and lockable through
// Admin › Policy settings. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { StatutoryOutputSettingsScreen } from "@/features/payroll/statutory-outputs";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Statutory output settings" };

export default async function StatutoryOutputSettingsPage() {
  const { session } = await pageSession();
  const all = (code: string) => holdsForAllBranches(session.permissions, code);
  const canManage = all("payroll.settings.manage");
  const may = canManage || all("payroll.runs.view") || all("payroll.runs.manage") || all("payroll.runs.approve");
  return (
    <>
      <AppHeader title="Statutory output settings" />
      <PageMain>
        <PageHeader
          title="Statutory outputs"
          description="How the ECR counts half days of loss of pay, and the format each statutory file follows with its source. Owner-approved; awaiting your payroll adviser's confirmation."
        />
        {may ? <StatutoryOutputSettingsScreen csrfToken={session.csrfToken} canManage={canManage} /> : <NoAccess what="statutory output settings" />}
      </PageMain>
    </>
  );
}