// Leave and work from home (07-01; LVE-001, LVE-004; IMP-155, the design's "Leave & work from
// home"): the signed-in person's balances, requests, Apply leave and Request WFH.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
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
        <PageHeader title="Leave & work from home" description="Your balances, requests and days from home. Weekly offs and your branch's holidays are left out automatically." />
        <MyLeaveScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} startApplying={apply === "1" && session.employee != null} />
      </PageMain>
    </>
  );
}
