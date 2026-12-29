// Salary structures and employees' salaries (PAY-003, PAY-004; Salary.dc.html).
import Link from "next/link";
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { SalaryStructuresScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";
import { Upload } from "lucide-react";
import { buttonClass } from "@/components/app/classes";

export const metadata: Metadata = { title: "Salary structures" };

export default async function SalaryStructuresPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Salary structures" />
      <PageMain>
        <PageHeader
          actions={
            canAll("payroll.salary.manage") ? (
              <Link href="/payroll/salary/import" className={buttonClass}>
                <Upload aria-hidden="true" className="size-4" />
                Import salaries
              </Link>
            ) : undefined
          }
          title="Salary structures"
          description="Templates that split a CTC into components, and each employee's salary from a date. Nobody records their own salary."
        />
        {canAll("payroll.salary.view", "payroll.salary.manage") ? (
          <SalaryStructuresScreen csrfToken={session.csrfToken} canManage={canAll("payroll.salary.manage")} />
        ) : (
          <NoAccess what="salary structures" />
        )}
      </PageMain>
    </>
  );
}