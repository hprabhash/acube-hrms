// Appraisals, the employee's own (IMP-183; owner decision 2026-12-16 item 23; PERF-001): the yearly
// appraisal's stage, the self-review, and the rating once HR has signed it off. Every signed-in user;
// the API shows each person only their own.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain, TabLinks } from "@/components/app/kit";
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
        {/* The header card is the screen's: its title carries the cycle's year and its stage strip
            the appraisal's stage (UX-E-402, 403, 413). */}
        <MyAppraisalsScreen
          csrfToken={session.csrfToken}
          timeZone={session.organization.timezone}
          tabs={<TabLinks label="Appraisals" tabs={APPRAISAL_TABS} current="mine" />}
        />
      </PageMain>
    </>
  );
}
