// Employees (03-02; HR-002, HR-004): the company directory, and adding a person.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { DirectoryScreen } from "@/features/employees/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Employees" };

export default async function EmployeesPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Employees" />
      <PageMain>
        <PageHeader title="Employees" description={`Everyone at ${session.organization.name}. Open a person to see their profile.`} />
        {can("employees.directory.view") ? (
          <DirectoryScreen csrfToken={session.csrfToken} canViewRecords={can("employees.records.view")} canManage={can("employees.records.manage")} />
        ) : (
          <NoAccess what="the employee directory" />
        )}
      </PageMain>
    </>
  );
}
