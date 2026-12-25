// Timesheet (13-01, 13-02; TIME-001 to TIME-005, TIME-008): a week of entries on assigned projects.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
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
        {/* The header card (title, week stepper, status band) is drawn by the screen (UX-C-001). */}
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
