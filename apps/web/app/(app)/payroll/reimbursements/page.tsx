// Reimbursements, payroll's view (CLM-001; IMP-113; Reimbursements.dc.html, payroll view). Readable
// with the salary codes or payroll.runs.manage (the API's rule); salary managers verify and
// reject, never their own claim; settings managers edit the claim types.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { PayrollReimbursementsScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Reimbursements" };

export default async function PayrollReimbursementsPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Reimbursements" />
      <PageMain>
        {canAll("payroll.salary.view", "payroll.salary.manage", "payroll.runs.manage") ? (
          <PayrollReimbursementsScreen
            csrfToken={session.csrfToken}
            canManage={canAll("payroll.salary.manage")}
            canSettings={canAll("payroll.settings.manage")}
            canReadTypes={canAll("payroll.settings.manage", "payroll.salary.view", "payroll.salary.manage")}
            selfId={session.employee?.id ?? null}
            canExport={canAll("payroll.reimbursements.export")}
          />
        ) : (
          <>
            <PageHeader title="Reimbursements" />
            <NoAccess what="reimbursement claims" />
          </>
        )}
      </PageMain>
    </>
  );
}
