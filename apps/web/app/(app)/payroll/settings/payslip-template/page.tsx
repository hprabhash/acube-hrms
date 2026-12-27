// Payroll › Settings › Payslip template (UX-D-027; owner decision D-79, 2026-12-27; IMP-399): what
// the payslip PDF shows beyond the earnings and deductions. Changed by the payroll settings holder
// (all branches), read by salary readers; versioned and lockable through Admin › Policy settings.
// The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { PayslipTemplateScreen } from "@/features/payroll/payslip-template";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Payslip template" };

export default async function PayslipTemplatePage() {
  const { session } = await pageSession();
  const all = (code: string) => holdsForAllBranches(session.permissions, code);
  const canManage = all("payroll.settings.manage");
  const may = canManage || all("payroll.salary.manage") || all("payroll.salary.view");
  return (
    <>
      <AppHeader title="Payslip template" />
      <PageMain>
        <PageHeader
          title="Payslip template"
          description="What the payslip PDF shows beyond the earnings and deductions. Provisional defaults until the company confirms them."
        />
        {may ? <PayslipTemplateScreen csrfToken={session.csrfToken} canManage={canManage} /> : <NoAccess what="the payslip template" />}
      </PageMain>
    </>
  );
}
