// HR › Employees › Records settings (Z-41c2, IMP-342): the certification reminder days. Read by
// employee records holders, changed by records managers for all branches; an org admin can lock
// them in Admin › Policy settings. The API checks again.
import Link from "next/link";
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { RecordSettingsScreen } from "@/features/employees/record-settings";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Records settings" };

export default async function RecordSettingsPage() {
  const { session, can } = await pageSession();
  const canManage = holdsForAllBranches(session.permissions, "employees.records.manage");
  return (
    <>
      <AppHeader title="Records settings" />
      <PageMain>
        <p className="text-[13px]">
          <Link href="/hr/employees" className="text-ac-link hover:underline">
            ← Employees
          </Link>
        </p>
        <PageHeader title="Records settings" description="How the company keeps employee records: when people are reminded that a certification expires." />
        {can("employees.records.view", "employees.records.manage") ? (
          <RecordSettingsScreen csrfToken={session.csrfToken} canManage={canManage} />
        ) : (
          <NoAccess what="the employee records settings" />
        )}
      </PageMain>
    </>
  );
}
