// Reports & insights (14-01; RPT-001; matrix row "Reports", V X b for hr): each report shows
// when the viewer also holds its module's read code (IMP-070).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import Link from "next/link";
import { Bookmark } from "lucide-react";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { buttonClass } from "@/components/app/classes";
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
  // Z-26e (D-18 (6)): claims billable to a client project, read with the billing code (the API
  // needs it in all branches).
  if (
    can("employees.directory.view") &&
    can("projects.master.view") &&
    can("projects.billing.view")
  )
    available.push("billable_expenses");
  // Z-40b1 (D-24 (5)): utilisation reads timesheets and projects; assets the register; the help
  // desk report counts the queues the viewer handles.
  if (
    can("employees.directory.view") &&
    can("timesheets.view") &&
    can("projects.master.view")
  )
    available.push("utilisation");
  if (can("employees.directory.view") && can("assets.view"))
    available.push("assets");
  if (
    can("employees.directory.view") &&
    ["it", "hr", "payroll", "facilities"].some((q) => can(`helpdesk.${q}.handle`))
  )
    available.push("helpdesk");
  // Z-40b2 (D-24 (5), (6)): claim and advance amounts for payroll salary readers (the API needs the
  // code in all branches); the access review for those who view roles and sign-in accounts.
  if (can("employees.directory.view") && can("payroll.salary.view"))
    available.push("claims_advances");
  if (can("access.roles.view") && can("users.view"))
    available.push("access_review");
  return (
    <>
      <AppHeader title="Reports" />
      <PageMain>
        <PageHeader
          title="Reports"
          // UX-E-420: the export's one-line description (Reports.dc.html L1004-1016).
          description="Ready-made reports for your role. Preview, filter, export or schedule them."
          actions={
            can("reports.view") ? (
              <Link href="/reports/saved" className={buttonClass}>
                <Bookmark aria-hidden="true" className="size-[15px]" strokeWidth={1.75} />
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
