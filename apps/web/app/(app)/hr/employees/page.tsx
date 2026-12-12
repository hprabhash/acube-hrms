// Employees (03-02; HR-002, HR-004): the company directory, and adding a person.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { DirectoryScreen } from "@/features/employees/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Employees" };

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function EmployeesPage({ searchParams }: { searchParams: Search }) {
  const { session, can } = await pageSession();
  // ?new=1 comes from the top bar's quick action (IMP-075).
  const { new: addNew } = await searchParams;
  return (
    <>
      <AppHeader title="Employees" />
      <PageMain>
        <PageHeader title="Employees" description={`Everyone at ${session.organization.name}. Open a person to see their profile.`} />
        {can("employees.directory.view") ? (
          <DirectoryScreen csrfToken={session.csrfToken} canViewRecords={can("employees.records.view")} canManage={can("employees.records.manage")} startAdding={addNew === "1"} />
        ) : (
          <NoAccess what="the employee directory" />
        )}
      </PageMain>
    </>
  );
}
