// An employee's profile (01-02 for HR; HR-001, HR-016): details and position history, with
// edits and position changes for records managers. The API limits it to the caller's branches.
import Link from "next/link";
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { ProfileScreen } from "@/features/employees/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Employee" };

export default async function EmployeePage({ params }: { params: Promise<{ employeeId: string }> }) {
  const { session, can } = await pageSession();
  const { employeeId } = await params;
  return (
    <>
      <AppHeader title="Employee" />
      <PageMain>
        <p className="text-[13px]">
          <Link href="/hr/employees" className="text-ac-link hover:underline">
            ← Employees
          </Link>
        </p>
        {can("employees.records.view") ? (
          <ProfileScreen
            csrfToken={session.csrfToken}
            employeeId={employeeId}
            canManage={can("employees.records.manage")}
            canInvite={can("employees.invitations.create")}
            canViewBank={can("employees.bank.view")}
            canManageBank={can("employees.bank.manage")}
            canViewLeave={can("leave.view", "leave.manage")}
            canManageLeave={can("leave.manage")}
            canViewAttendance={can("attendance.view", "attendance.manage")}
            canManageAttendance={can("attendance.manage")}
            canViewDocuments={can("employees.documents.view", "employees.documents.manage")}
            canManageDocuments={can("employees.documents.manage")}
            canManageExits={can("exits.manage")}
            canViewAssets={can("assets.view", "assets.manage")}
            canViewDirectory={can("employees.directory.view")}
            year={Number(businessDate(session.organization.timezone).slice(0, 4))}
            today={businessDate(session.organization.timezone)}
            timeZone={session.organization.timezone}
          />
        ) : (
          <NoAccess what="employee records" />
        )}
      </PageMain>
    </>
  );
}
