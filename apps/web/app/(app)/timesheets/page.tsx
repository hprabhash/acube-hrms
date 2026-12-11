// Timesheet (13-01, 13-02; TIME-001 to TIME-005, TIME-008): a week of entries on assigned projects.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
import { MyTimesheetScreen } from "@/features/timesheets/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Timesheet" };

export default async function TimesheetPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const { session } = await pageSession();
  const timeZone = session.organization.timezone;
  const { week } = await searchParams;
  const start =
    week && /^\d{4}-\d{2}-\d{2}$/.test(week) && !Number.isNaN(Date.parse(week))
      ? week
      : undefined;
  return (
    <>
      <AppHeader title="Timesheet" />
      <PageMain>
        <PageHeader
          title="Timesheet"
          description="Log time against projects you are assigned to. Entries lock once approved."
        />
        <MyTimesheetScreen
          csrfToken={session.csrfToken}
          today={businessDate(timeZone)}
          week={start}
          timeZone={timeZone}
        />
      </PageMain>
    </>
  );
}
