// Leave and work from home (07-01; LVE-001, LVE-004; IMP-155, the design's "Leave & work from
// home"): the signed-in person's balances, requests, Apply leave and Request WFH.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyLeaveScreen } from "@/features/leave/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Leave" };

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function LeavePage({ searchParams }: { searchParams: Search }) {
  const { session } = await pageSession();
  // ?apply=1 comes from the top bar's quick action (IMP-075).
  const { apply } = await searchParams;
  return (
    <>
      <AppHeader title="Leave" />
      <PageMain>
        {/* The header card with the actions and the balances band is drawn by the screen (UX-C-035). */}
        <MyLeaveScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} timeZone={session.organization.timezone} startApplying={apply === "1" && session.employee != null} />
      </PageMain>
    </>
  );
}
