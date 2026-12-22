// Team reports (Z-40c1; owner decision D-24 (6); KL-96): a manager's leave, attendance and timesheet
// hours for their current direct reports. No grant is needed: the API answers from the reporting
// line on the company's date, and someone who manages no one sees empty reports.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
import { TeamReportsScreen } from "@/features/reports/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Team reports" };

export default async function TeamReportsPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Team reports" />
      <PageMain>
        <PageHeader title="Team reports" description="Leave, attendance and timesheet hours for the people who report to you, counted as the company reports count them." />
        <TeamReportsScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
      </PageMain>
    </>
  );
}
