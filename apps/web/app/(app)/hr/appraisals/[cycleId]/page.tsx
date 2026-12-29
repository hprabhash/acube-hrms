// One appraisal cycle for HR (IMP-183; owner decision 2026-12-16 item 23; PERF-001): its progress,
// the appraisals of the employees the caller covers, the sign-off and the appraiser; with
// appraisals.manage for all branches, the cycle's dates and closing it; with appraisals.export, its
// ratings as a private CSV file (D-78 (7)). The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { HrAppraisalCycleScreen } from "@/features/appraisals/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Appraisal cycle" };

export default async function HrAppraisalCyclePage({ params }: { params: Promise<{ cycleId: string }> }) {
  const { session, can } = await pageSession();
  const { cycleId } = await params;
  return (
    <>
      <AppHeader title="Appraisals" />
      <PageMain>
        {can("appraisals.manage") ? (
          <HrAppraisalCycleScreen
            csrfToken={session.csrfToken}
            cycleId={cycleId}
            manage={holdsForAllBranches(session.permissions, "appraisals.manage")}
            canExport={can("appraisals.export")}
            timeZone={session.organization.timezone}
          />
        ) : (
          <>
            <PageHeader title="Appraisal cycle" />
            <NoAccess what="managing appraisals" />
          </>
        )}
      </PageMain>
    </>
  );
}
