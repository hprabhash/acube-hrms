// HR › Appraisals settings (IMP-183; owner decision 2026-12-16 item 23; PERF-001): the rating scale
// and the stages, area appraisals of the policy settings (versioned, audited, lockable).
// appraisals.manage for all branches (the API's rule; it checks again).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AppraisalSettingsScreen } from "@/features/appraisals/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Appraisals settings" };

export default async function AppraisalSettingsRoute() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Appraisals settings" />
      <PageMain>
        {holdsForAllBranches(session.permissions, "appraisals.manage") ? (
          <AppraisalSettingsScreen csrfToken={session.csrfToken} />
        ) : (
          <>
            <PageHeader title="Appraisals settings" />
            <NoAccess what="the appraisals settings" />
          </>
        )}
      </PageMain>
    </>
  );
}
