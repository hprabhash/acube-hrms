// Appraisals, the appraiser's (IMP-183; owner decision 2026-12-16 item 23; PERF-001): the people the
// caller appraises, their self-reviews, and the rating with comments. Every signed-in user; the API
// shows only the appraisals the caller is the appraiser of.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { APPRAISAL_TABS } from "@/features/appraisals/appraisals-client";
import { TeamAppraisalsScreen } from "@/features/appraisals/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Team reviews" };

export default async function TeamAppraisalsPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Appraisals" />
      <PageMain>
        <PageHeader title="Appraisals" description="Rate the people you appraise on the cycle's scale, with comments. HR signs each one off; ratings have no effect on pay."
          tabs={<TabLinks label="Appraisals" tabs={APPRAISAL_TABS} current="team" />}
        />
        <TeamAppraisalsScreen csrfToken={session.csrfToken} />
      </PageMain>
    </>
  );
}
