// Salary structures and employees' salaries (PAY-003, PAY-004; Salary.dc.html).
import Link from "next/link";
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { SalaryStructuresScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Salary structures" };

export default async function SalaryStructuresPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Salary structures" />
      <PageMain>
        <PageHeader
          title="Salary structures"
          description="Templates that split a CTC into components, and each employee's salary from a date. Nobody records their own salary."
        />
        {/* Z-43c (IMP-354): salaries from a CSV file, for those who record them. */}
        {canAll("payroll.salary.manage") && (
          <p className="text-[13px]">
            <Link href="/payroll/salary/import" className="text-ac-link hover:underline">
              Import salaries
            </Link>
          </p>
        )}
        {canAll("payroll.salary.view", "payroll.salary.manage") ? (
          <SalaryStructuresScreen csrfToken={session.csrfToken} canManage={canAll("payroll.salary.manage")} />
        ) : (
          <NoAccess what="salary structures" />
        )}
      </PageMain>
    </>
  );
}