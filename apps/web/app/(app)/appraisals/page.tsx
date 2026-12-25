// Appraisals, the employee's own (IMP-183; owner decision 2026-12-16 item 23; PERF-001): the yearly
// appraisal's stage, the self-review, and the rating once HR has signed it off. Every signed-in user;
// the API shows each person only their own.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { APPRAISAL_TABS } from "@/features/appraisals/appraisals-client";
import { MyAppraisalsScreen } from "@/features/appraisals/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Appraisals" };

export default async function AppraisalsPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Appraisals" />
      <PageMain>
        <PageHeader title="Appraisals" description="Your yearly appraisal: your self-review, your manager's rating with comments, and HR's sign-off. No effect on pay."
          tabs={<TabLinks label="Appraisals" tabs={APPRAISAL_TABS} current="mine" />}
        />
        <MyAppraisalsScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
      </PageMain>
    </>
  );
}
