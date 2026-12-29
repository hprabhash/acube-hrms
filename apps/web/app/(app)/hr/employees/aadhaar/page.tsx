// HR › Employees › Aadhaar notice (IMP-171; IMP-170 API; owner decision 2026-12-16 F6 and F7,
// BR-DATA-002): the purpose notice shown before anyone records the Aadhaar last 4 digits. Read by
// employee records holders, changed by records managers for all branches; each change is a new
// notice version, and an org admin can lock it in Admin › Policy settings. The API checks again.
import Link from "next/link";
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AadhaarNoticeScreen } from "@/features/employees/aadhaar";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Aadhaar notice" };

export default async function AadhaarNoticePage() {
  const { session, can } = await pageSession();
  const canManage = holdsForAllBranches(session.permissions, "employees.records.manage");
  return (
    <>
      <AppHeader title="Aadhaar notice" />
      <PageMain>
        <p className="text-[13px]">
          <Link href="/hr/employees" className="text-ac-link hover:underline">
            ← Employees
          </Link>
        </p>
        <PageHeader
          title="Aadhaar notice"
          description="What people read before their last 4 Aadhaar digits are recorded. Only those 4 digits are kept, with consent; the full number never is."
        />
        {can("employees.records.view", "employees.records.manage") ? (
          <AadhaarNoticeScreen csrfToken={session.csrfToken} canManage={canManage} />
        ) : (
          <NoAccess what="the Aadhaar notice" />
        )}
      </PageMain>
    </>
  );
}