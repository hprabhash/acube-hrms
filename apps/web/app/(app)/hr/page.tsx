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

/** "Saturday, 12 December 2026, 10:30": when the page is opened, in the company's time zone
 * (UX-A-032; HRDashboard.dc.html L1006 "As of ..."). */
function asOfWords(timeZone: string, at = new Date()): string {
  const date = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone }).format(at);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(at);
  return `${date.replace(/^(\w+) /, "$1, ")}, ${time}`;
}

export default async function PeopleOverviewPage() {
  const { session, can } = await pageSession();
  const today = businessDate(session.organization.timezone);
  const allowed = can("reports.view") && can("employees.directory.view");
  return (
    <>
      <AppHeader title="People overview" />
      <PageMain>
        {/* The header, with its branch filter, is drawn by the overview itself (UX-A-032). */}
        {!allowed && <PageHeader title="People overview" />}
        {allowed ? (
          <PeopleOverviewScreen
            csrfToken={session.csrfToken}
            asOf={asOfWords(session.organization.timezone)}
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
