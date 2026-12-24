// One full-and-final settlement (HR-011; IMP-125, IMP-126b): its lines, compute, approve by someone
// else (never the leaver), the statement, the bank advice and marking it paid.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { SettlementScreen } from "@/features/payroll/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Settlement" };

export default async function SettlementRoute({ params }: { params: Promise<{ runId: string }> }) {
  const { session, can, canAll } = await pageSession();
  const { runId } = await params;
  return (
    <>
      <AppHeader title="Settlement" />
      <PageMain>
        {canAll("payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve") ? (
          <SettlementScreen
            csrfToken={session.csrfToken}
            runId={runId}
            canManage={canAll("payroll.runs.manage")}
            canApprove={canAll("payroll.runs.approve")}
            canBank={can("employees.bank.view", "employees.bank.manage")}
            canExportBankAdvice={holdsForAllBranches(session.permissions, "payroll.bank_advice.export")}
          />
        ) : (
          <NoAccess what="payroll runs" />
        )}
      </PageMain>
    </>
  );
}
