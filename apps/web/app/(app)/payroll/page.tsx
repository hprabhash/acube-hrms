// Payroll runs (PAY-005; Payroll.dc.html; matrix row "Payroll runs"): every month's run, with a
// Settlements tab for the full-and-final settlements (IMP-126b).
import Link from "next/link";
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { PayrollRunsScreen } from "@/features/payroll/screens";
import { RunsTabs } from "@/features/payroll/runs-tabs";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Payroll runs" };

export default async function PayrollRunsPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Payroll runs" />
      <PageMain>
        <PageHeader
          title="Payroll runs"
          description="Open a month, record its changes, compute, have someone else approve and lock it, then mark it paid. Statutory figures are provisional defaults until the owner approves them."
        />
        {canAll("payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve") ? (
          <>
            <RunsTabs current="runs" />
            {/* Z-43e (IMP-356): the tax year's pay before ACUBE, for those who run payroll. */}
            {canAll("payroll.runs.manage") && (
              <p className="text-[13px]">
                <Link href="/payroll/ytd-import" className="text-ac-link hover:underline">
                  Import year-to-date figures
                </Link>
              </p>
            )}
            <PayrollRunsScreen
              csrfToken={session.csrfToken}
              canManage={canAll("payroll.runs.manage")}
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