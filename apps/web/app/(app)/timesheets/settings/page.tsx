// Timesheets › Settings (IMP-161; IMP-160 API; owner decision 2026-12-16 item 15, BR-TIM-001): the
// deadline, the reminders, the daily note threshold, reopening and Done %. For an org admin or HR
// (all branches), as Admin › Approval settings; versioned and lockable through Admin › Policy
// settings. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { TimesheetSettingsScreen } from "@/features/timesheets/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Timesheet settings" };

export default async function TimesheetSettingsPage() {
  const { session } = await pageSession();
  const may = ["organization.settings.manage", "leave.manage"].some((code) => holdsForAllBranches(session.permissions, code));
  return (
    <>
      <AppHeader title="Timesheet settings" />
      <PageMain>
        <PageHeader
          title="Timesheet settings"
          description="When a week is due, when people are reminded, when a long day needs a note, and whether approvers may reopen a week. Provisional defaults until the company confirms them."
        />
        {may ? <TimesheetSettingsScreen csrfToken={session.csrfToken} canManage={may} /> : <NoAccess what="timesheet settings" />}
      </PageMain>
    </>
  );
}