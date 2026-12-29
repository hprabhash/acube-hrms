// Payroll reports (PAY-010, IMP-102; PayrollReports.dc.html): register, cost by department,
// salary structure and year to date. Run readers and salary readers each see their own tabs.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { PayrollReportsScreen } from "@/features/payroll/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Payroll reports" };

export default async function PayrollReportsPage() {
  const { session, can, canAll } = await pageSession();
  const canRuns = canAll("payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve");
  // Salaries are readable with the salary codes only (employee_salaries policy).
  const canSalary = canAll("payroll.salary.view", "payroll.salary.manage");
  return (
    <>
      <AppHeader title="Payroll reports" />
      <PageMain>
        {canRuns || canSalary ? (
          <PayrollReportsScreen
            csrfToken={session.csrfToken}
            canRuns={canRuns}
            canSalary={canSalary}
            canExport={can("payroll.reports.export")}
            today={businessDate(session.organization.timezone)}
          />
        ) : (
          <>
            {/* With access, the reports draw the header card with their tabs (UX-D-030). */}
            <PageHeader title="Payroll reports" />
            <NoAccess what="payroll reports" />
          </>
        )}
      </PageMain>
    </>
  );
}