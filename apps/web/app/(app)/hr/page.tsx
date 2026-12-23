// People overview (03-01, the HR dashboard; IMP-072): figures from the reports (IMP-070) for
// readers of reports.view with the directory; each card also needs its report's module code,
// as on the Reports page (leave.view also shows who is on leave today), and the inbox needs
// approvals.decide. The bank detail changes card needs employees.bank.view or .manage (IMP-143).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { PeopleOverviewScreen } from "@/features/reports/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "People overview" };

export default async function PeopleOverviewPage() {
  const { session, can } = await pageSession();
  const today = businessDate(session.organization.timezone);
  const allowed = can("reports.view") && can("employees.directory.view");
  return (
    <>
      <AppHeader title="People overview" />
      <PageMain>
        <PageHeader
          title="People overview"
          description={`Headcount, joiners and leavers, attendance and leave as of ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${today}T00:00:00Z`))}. Open positions are not built yet.`}
        />
        {allowed ? (
          <PeopleOverviewScreen
            csrfToken={session.csrfToken}
            today={today}
            timeZone={session.organization.timezone}
            can={{
              leave: can("leave.view"),
              attendance: can("attendance.view"),
              approvals: can("approvals.decide"),
              bankChanges: can("employees.bank.view") || can("employees.bank.manage"),
              audit: can("audit.view"),
            }}
          />
        ) : (
          <NoAccess what="the people overview" />
        )}
      </PageMain>
    </>
  );
}
