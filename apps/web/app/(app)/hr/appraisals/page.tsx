// Appraisals, HR's cycles (IMP-183; owner decision 2026-12-16 item 23; PERF-001; Appraisals.dc.html's
// HR view): open a yearly cycle, follow its progress, and the settings. appraisals.manage (all
// branches to open, change and close a cycle; the API checks again).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { HrAppraisalCyclesScreen } from "@/features/appraisals/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Appraisals" };

export default async function HrAppraisalsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Appraisals" />
      <PageMain>
        {can("appraisals.manage") ? (
          <HrAppraisalCyclesScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
        ) : (
          <>
            <PageHeader title="Appraisals" />
            <NoAccess what="managing appraisals" />
          </>
        )}
      </PageMain>
    </>
  );
}
