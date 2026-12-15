// Payroll runs (PAY-005; Payroll.dc.html; matrix row "Payroll runs"): every month's run, with a
// Settlements tab for the full-and-final settlements (IMP-126b).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { PayrollRunsScreen } from "@/features/payroll/screens";
import { RunsTabs } from "@/features/payroll/runs-tabs";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Payroll runs" };

export default async function PayrollRunsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Payroll runs" />
      <PageMain>
        <PageHeader
          title="Payroll runs"
          description="Open a month, record its changes, compute, have someone else approve and lock it, then mark it paid. Statutory figures are provisional defaults until the owner approves them."
        />
        {can("payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve") ? (
          <>
            <RunsTabs current="runs" />
            <PayrollRunsScreen
              csrfToken={session.csrfToken}
              canManage={can("payroll.runs.manage")}
              today={businessDate(session.organization.timezone)}
            />
          </>
        ) : (
          <NoAccess what="payroll runs" />
        )}
      </PageMain>
    </>
  );
}