// Holiday calendar, HR editor (03-08; HR-015).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { HolidayCalendarScreen } from "@/features/organization/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Holiday calendar" };

export default async function HolidayCalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can } = await pageSession();
  const { year: raw } = await searchParams;
  const thisYear = Number(businessDate(session.organization.timezone).slice(0, 4));
  const asked = Number(raw);
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : thisYear;
  return (
    <>
      <AppHeader title="Holiday calendar" />
      <PageMain>
        <PageHeader
          title="Holiday calendar"
          description="Set the year's holidays for the whole organisation, and extra holidays for a branch. Employees see a calendar once it is published."
        />
        {can("holidays.calendar.manage") ? (
          <HolidayCalendarScreen csrfToken={session.csrfToken} year={year} timeZone={session.organization.timezone} />
        ) : (
          <NoAccess what="the holiday calendar editor" />
        )}
      </PageMain>
    </>
  );
}
