// Employees (03-02; HR-002, HR-004): the company directory, and adding a person. Records holders
// find the Aadhaar notice from here (IMP-171).
import Link from "next/link";
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { IdCard, Landmark, Settings, Upload } from "lucide-react";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { buttonClass } from "@/components/app/classes";
import { cn } from "@/lib/utils";
import { DirectoryScreen } from "@/features/employees/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Employees" };

type Search = Promise<Record<string, string | string[] | undefined>>;

// The record links sit in the header as quiet ghost buttons beside Add employee (UX-B-010): the
// design has Export and Add employee only, and these are the app's own record tools.
const ghost = cn(buttonClass, "border-transparent bg-transparent");

export default async function EmployeesPage({ searchParams }: { searchParams: Search }) {
  const { session, can } = await pageSession();
  // ?new=1 comes from the top bar's quick action (IMP-075).
  const { new: addNew } = await searchParams;
  const title = "Employees";
  const description = `Everyone at ${session.organization.name}. Open a person to see their profile.`;
  const records = can("employees.records.view", "employees.records.manage");
  const links = (
    <>
      {records && (
        <>
          <Link href="/hr/employees/aadhaar" className={ghost}>
            <IdCard aria-hidden="true" className="size-4" />
            Aadhaar notice
          </Link>
          <Link href="/hr/employees/settings" className={ghost}>
            <Settings aria-hidden="true" className="size-4" />
            Records settings
          </Link>
        </>
      )}
      {can("employees.records.manage") && (
        <Link href="/hr/employees/import" className={ghost}>
          <Upload aria-hidden="true" className="size-4" />
          Import employees
        </Link>
      )}
      {/* Z-43b (IMP-353): bank managers import accounts on the same page. */}
      {can("employees.bank.manage") && (
        <Link href="/hr/employees/import#bank-account-import" className={ghost}>
          <Landmark aria-hidden="true" className="size-4" />
          Import bank accounts
        </Link>
      )}
    </>
  );
  return (
    <>
      <AppHeader title="Employees" />
      <PageMain wide>
        {can("employees.directory.view") ? (
          <DirectoryScreen
            csrfToken={session.csrfToken}
            canViewRecords={can("employees.records.view")}
            canManage={can("employees.records.manage")}
            startAdding={addNew === "1"}
            canExport={can("employees.export")}
            canAnnounce={can("announcements.manage")}
            canManageDocuments={can("employees.documents.manage")}
            canManageUsers={can("users.manage")}
            header={{ title, description, actions: links }}
          />
        ) : (
          <>
            <PageHeader title={title} description={description} actions={links} />
            <NoAccess what="the employee directory" />
          </>
        )}
      </PageMain>
    </>
  );
}
