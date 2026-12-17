// Payroll settings (PAY-007, PAY-003; PayrollSettings.dc.html; matrix "Payroll settings").
import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, buttonClass } from "@/components/app/kit";
import { PayrollSettingsScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Payroll settings" };

export default async function PayrollSettingsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Payroll settings" />
      <PageMain>
        <PageHeader
          title="Payroll settings"
          description="Pay schedule, statutory deductions, the default tax regime and salary components. Changes apply from the next computed run. Statutory values are provisional defaults until the owner approves them."
          actions={
            can("payroll.settings.manage", "payroll.salary.view", "payroll.salary.manage") ? (
              <>
                <Link className={buttonClass} href="/payroll/settings/loans">
                  Loans and advances
                </Link>
                <Link className={buttonClass} href="/payroll/settings/reimbursements">
                  Reimbursements
                </Link>                {can("payroll.settings.manage") && (
                  <Link className={buttonClass} href="/payroll/settings/statutory-outputs">
                    Statutory outputs
                  </Link>
                )}
              </>
            ) : undefined
          }
        />
        {can("payroll.settings.manage", "payroll.salary.view", "payroll.salary.manage") ? (
          <PayrollSettingsScreen csrfToken={session.csrfToken} canManage={can("payroll.settings.manage")} />
        ) : (
          <NoAccess what="payroll settings" />
        )}
      </PageMain>
    </>
  );
}