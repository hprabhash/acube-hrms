// My holidays (01-06; PORT-003): the published holidays for the user's branch and the
// whole organisation.
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, buttonClass } from "@/components/app/kit";
import { MyHolidaysScreen } from "@/features/organization/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Holidays" };

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session, can } = await pageSession();
  const today = businessDate(session.organization.timezone);
  const { year: raw } = await searchParams;
  const asked = Number(raw);
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : Number(today.slice(0, 4));
  return (
    <>
      <AppHeader title="Holidays" />
      <PageMain>
        <PageHeader
          title={`Holidays ${year}`}
          description="Holidays for your branch and the whole organisation."
          actions={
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
          }
        />
        {can("holidays.view") ? <MyHolidaysScreen key={year} csrfToken={session.csrfToken} year={year} today={today} /> : <NoAccess what="holidays" />}
      </PageMain>
    </>
  );
}
