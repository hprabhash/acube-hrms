// Employees › Import (Z-43a and Z-43b; owner decisions D-37, D-32 (2) and D-28 (1); IMP-351,
// IMP-353): people, and their bank accounts, from CSV files, checked row by row with the rules of
// adding one and saved whole or not at all. Each import shows to whoever may run it (records
// managers, bank managers); the API checks again, person by person.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { BankAccountImportScreen, EmployeeImportScreen } from "@/features/employees/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Import employees" };

export default async function EmployeeImportPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Import employees" />
      <PageMain>
        <PageHeader title="Import employees" description="Add many people at once from a spreadsheet saved as CSV, keeping the employee codes they already have, and then their bank accounts." />
        {!can("employees.records.manage", "employees.bank.manage") && <NoAccess what="the employee import" />}
        {can("employees.records.manage") && <EmployeeImportScreen csrfToken={session.csrfToken} />}
        {can("employees.bank.manage") && <BankAccountImportScreen csrfToken={session.csrfToken} />}
      </PageMain>
    </>
  );
}
