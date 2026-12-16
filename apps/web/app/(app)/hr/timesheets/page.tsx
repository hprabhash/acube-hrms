// Timesheets (TIME; matrix row "Timesheets", V a): the weeks of the people the grant covers.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { TimesheetWeeksScreen } from "@/features/timesheets/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Timesheet weeks" };

export default async function TimesheetWeeksPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Timesheet weeks" />
      <PageMain>
        <PageHeader
          title="Timesheet weeks"
          description="Everyone's timesheet weeks and their decisions, with weeks submitted late or still open after the deadline marked. The 8-hour rule and extra-hours approval wait for the timesheet policy."
        />
        {can("timesheets.view") ? (
          <TimesheetWeeksScreen csrfToken={session.csrfToken} />
        ) : (
          <NoAccess what="timesheets" />
        )}
      </PageMain>
    </>
  );
}
