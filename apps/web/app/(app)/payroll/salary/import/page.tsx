// Salary structures › Import (Z-43c; owner decision D-37; IMP-354): salary revisions from a CSV file,
// checked row by row with the rules of recording one and saved whole or not at all. For those who
// record salaries (payroll.salary.manage, all branches); the API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { SalaryImportScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Import salaries" };

export default async function SalaryImportPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Import salaries" />
      <PageMain>
        <PageHeader title="Import salaries" description="Record many people's salaries at once from a spreadsheet saved as CSV, such as when moving from another system." />
        {canAll("payroll.salary.manage") ? <SalaryImportScreen csrfToken={session.csrfToken} /> : <NoAccess what="the salary import" />}
      </PageMain>
    </>
  );
}
