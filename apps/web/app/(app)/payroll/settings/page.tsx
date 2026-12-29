// Payroll settings (PAY-007, PAY-003; PayrollSettings.dc.html; matrix "Payroll settings"). A payroll
// adviser (payroll.statutory.confirm, Z-20, D-10) sees only the way to the statutory rules.
import type { Metadata } from "next";
import Link from "next/link";
import { FileText, Receipt, Scale, ScrollText, Wallet } from "lucide-react";
import { AppHeader } from "@/components/shell/app-header";
import { EmptyState, NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { buttonClass } from "@/components/app/classes";
import { PayrollSettingsScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Payroll settings" };

export default async function PayrollSettingsPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Payroll settings" />
      <PageMain>
        <PageHeader
          title="Payroll settings"
          description="Pay schedule, statutory deductions, the default tax regime and salary components. Changes apply from the next computed run. Statutory values are the owner-approved researched defaults, awaiting the payroll adviser's confirmation."
          actions={
            canAll("payroll.settings.manage", "payroll.salary.view", "payroll.salary.manage", "payroll.statutory.confirm") ? (
              <>
                {canAll("payroll.settings.manage", "payroll.statutory.confirm") && (
                  <Link className={buttonClass} href="/payroll/settings/statutory-rules">
                    <Scale aria-hidden="true" className="size-4" />
                    Statutory rules
                  </Link>
                )}
                {canAll("payroll.settings.manage", "payroll.salary.view", "payroll.salary.manage") && (
                  <>
                    <Link className={buttonClass} href="/payroll/settings/loans">
                      <Wallet aria-hidden="true" className="size-4" />
                      Loans and advances
                    </Link>
                    <Link className={buttonClass} href="/payroll/settings/reimbursements">
                      <Receipt aria-hidden="true" className="size-4" />
                      Reimbursements
                    </Link>
                    <Link className={buttonClass} href="/payroll/settings/payslip-template">
                      <ScrollText aria-hidden="true" className="size-4" />
                      Payslip template
                    </Link>
                  </>
                )}
                {canAll("payroll.settings.manage") && (
                  <Link className={buttonClass} href="/payroll/settings/statutory-outputs">
                    <FileText aria-hidden="true" className="size-4" />
                    Statutory outputs
                  </Link>
                )}
              </>
            ) : undefined
          }
        />
        {canAll("payroll.settings.manage", "payroll.salary.view", "payroll.salary.manage") ? (
          <PayrollSettingsScreen csrfToken={session.csrfToken} canManage={canAll("payroll.settings.manage")} />
        ) : canAll("payroll.statutory.confirm") ? (
          <EmptyState
            title="Statutory rules"
            action={
              <Link className={buttonClass} href="/payroll/settings/statutory-rules">
                Open the statutory rules
              </Link>
            }
          >
            As the payroll adviser, you confirm and lock the statutory rules.
          </EmptyState>
        ) : (
          <NoAccess what="payroll settings" />
        )}
      </PageMain>
    </>
  );
}