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
        {/* The editor draws the header card itself: the year and the calendar's actions sit in it
            (Holidays.dc.html L1064-1088; UX-B-028). */}
        {can("holidays.calendar.manage") ? (
          <HolidayCalendarScreen csrfToken={session.csrfToken} year={year} timeZone={session.organization.timezone} />
        ) : (
          <>
            <PageHeader title="Holiday calendar" />
            <NoAccess what="the holiday calendar editor" />
          </>
        )}
      </PageMain>
    </>
  );
}
