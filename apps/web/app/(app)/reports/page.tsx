// Reports & insights (14-01; RPT-001; matrix row "Reports", V X b for hr): each report shows
// when the viewer also holds its module's read code (IMP-070).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import Link from "next/link";
import {
  NoAccess,
  PageHeader,
  PageMain,
  buttonClass,
} from "@/components/app/kit";
import type { ReportId } from "@/features/reports/reports";
import { ReportsScreen } from "@/features/reports/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  const { session, can } = await pageSession();
  const available: ReportId[] = [];
  if (can("employees.directory.view")) available.push("headcount", "movement");
  if (can("employees.directory.view") && can("leave.view"))
    available.push("leave");
  if (can("employees.directory.view") && can("attendance.view"))
    available.push("attendance");
  if (
    can("employees.directory.view") &&
    can("timesheets.view") &&
    can("projects.master.view")
  )
    available.push("timesheets");
  return (
    <>
      <AppHeader title="Reports" />
      <PageMain>
        <PageHeader
          title="Reports"
          description="Headcount, joiners and leavers, leave, attendance and timesheet hours, with a CSV export. Save a report with its period and filters to open it again, share it or schedule it. Payroll, asset and help desk reports are not built yet."
          actions={
            can("reports.view") ? (
              <Link href="/reports/saved" className={buttonClass}>
                Saved reports
              </Link>
            ) : undefined
          }
        />
        {can("reports.view") ? (
          <ReportsScreen
            csrfToken={session.csrfToken}
            today={businessDate(session.organization.timezone)}
            available={available}
            canExport={can("reports.export")}
          />
        ) : (
          <NoAccess what="reports" />
        )}
      </PageMain>
    </>
  );
}
