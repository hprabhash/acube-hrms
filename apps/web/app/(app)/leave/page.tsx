// Leave (07-01; LVE-001, LVE-004): the signed-in person's balances, requests and Apply leave.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
import { MyLeaveScreen } from "@/features/leave/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Leave" };

export default async function LeavePage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Leave" />
      <PageMain>
        <PageHeader title="Leave" description="Your balances and requests. Weekly offs and your branch's holidays are left out automatically." />
        <MyLeaveScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
      </PageMain>
    </>
  );
}
