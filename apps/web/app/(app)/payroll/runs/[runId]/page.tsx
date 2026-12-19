// One payroll run (PAY-005, WF-19; Payroll.dc.html): review, employees, changes, statutory.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { PayrollRunScreen } from "@/features/payroll/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Payroll run" };

export default async function PayrollRunRoute({ params }: { params: Promise<{ runId: string }> }) {
  const { session, can } = await pageSession();
  const { runId } = await params;
  return (
    <>
      <AppHeader title="Payroll run" />
      <PageMain>
        {can("payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve") ? (
          <PayrollRunScreen
            csrfToken={session.csrfToken}
            runId={runId}
            canManage={can("payroll.runs.manage")}
            canApprove={can("payroll.runs.approve")}
            canExportBankAdvice={holdsForAllBranches(session.permissions, "payroll.bank_advice.export")}
            canExportReports={can("payroll.reports.export")}
          />
        ) : (
          <NoAccess what="payroll runs" />
        )}
      </PageMain>
    </>
  );
}