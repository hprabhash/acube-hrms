// Loans and advances, payroll's view (LOAN-001, LOAN-002; IMP-109; Loans.dc.html, payroll view).
// Readable with the salary codes (the API's rule); salary managers approve, reject and settle,
// never their own loan.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { PayrollLoansScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Loans & advances" };

export default async function PayrollLoansPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Loans & advances" />
      <PageMain>
        {canAll("payroll.salary.view", "payroll.salary.manage") ? (
          <PayrollLoansScreen
            csrfToken={session.csrfToken}
            canManage={canAll("payroll.salary.manage")}
            selfId={session.employee?.id ?? null}
            canExport={canAll("payroll.loans.export")}
          />
        ) : (
          <>
            <PageHeader title="Loans & advances" />
            <NoAccess what="loans and advances" />
          </>
        )}
      </PageMain>
    </>
  );
}