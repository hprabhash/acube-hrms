// Employees › Import (Z-43a; owner decisions D-37 and D-32 (2); IMP-351): people from a CSV file,
// checked row by row with the rules of adding an employee and saved whole or not at all. Records
// managers only; the API checks again, branch by branch.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { EmployeeImportScreen } from "@/features/employees/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Import employees" };

export default async function EmployeeImportPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Import employees" />
      <PageMain>
        <PageHeader title="Import employees" description="Add many people at once from a spreadsheet saved as CSV, keeping the employee codes they already have." />
        {can("employees.records.manage") ? <EmployeeImportScreen csrfToken={session.csrfToken} /> : <NoAccess what="the employee import" />}
      </PageMain>
    </>
  );
}
