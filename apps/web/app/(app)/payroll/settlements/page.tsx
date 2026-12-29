// Full-and-final settlements (HR-011; IMP-125, IMP-126b): payroll's list beside the runs, with the
// exits ready to settle. The design draws them as runs of kind "Settlement"; the API keeps them in
// their own list, so they are a tab next to the runs. Readable with the run codes (the API's rule,
// all-branch grants only).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { PayrollSettlementsScreen } from "@/features/payroll/screens";
import { RunsTabs } from "@/features/payroll/runs-tabs";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Settlements" };

export default async function PayrollSettlementsPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Payroll runs" />
      <PageMain>
        <PageHeader
          title="Payroll runs"
          description="Full-and-final settlements of leavers: start one once the last working day has passed, have someone else approve it, then pay it with the bank advice. The rules are provisional defaults until your payroll adviser confirms them."
        />
        {canAll("payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve") ? (
          <>
            <RunsTabs current="settlements" />
            <PayrollSettlementsScreen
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
