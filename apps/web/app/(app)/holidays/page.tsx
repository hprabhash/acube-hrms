// My holidays (01-06; PORT-003): the published holidays for the user's branch and the
// whole organisation.
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { buttonClass } from "@/components/app/classes";
import { MyHolidaysScreen } from "@/features/organization/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Holidays" };

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can } = await pageSession();
  const today = businessDate(session.organization.timezone);
  const { year: raw } = await searchParams;
  const asked = Number(raw);
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : Number(today.slice(0, 4));
  const header = {
    title: `Holidays ${year}`,
    description: "Holidays for your branch and the whole organisation.",
    actions: (
      <>
        <Link className={buttonClass} href={`/holidays?year=${year - 1}`} aria-label={`Holidays ${year - 1}`}>
          <ChevronLeft aria-hidden="true" className="size-4" />
          {year - 1}
        </Link>
        <Link className={buttonClass} href={`/holidays?year=${year + 1}`} aria-label={`Holidays ${year + 1}`}>
          {year + 1}
          <ChevronRight aria-hidden="true" className="size-4" />
        </Link>
      </>
    ),
  };
  return (
    <>
      <AppHeader title="Holidays" />
      <PageMain>
        {/* The list draws the header card, so "Add to my calendar" sits in it (UX-B-032). */}
        {can("holidays.view") ? (
          <MyHolidaysScreen key={year} csrfToken={session.csrfToken} year={year} today={today} header={header} />
        ) : (
          <>
            <PageHeader {...header} />
            <NoAccess what="holidays" />
          </>
        )}
      </PageMain>
    </>
  );
}
