// Onboarding, HR's pipeline (HR-006; IMP-122; Onboarding.dc.html): the KPIs, the joining calendar,
// what needs attention, the four-stage board, adding a joiner and each joiner's record.
// onboarding.manage acts; onboarding.it and onboarding.view read (the API's rule, IMP-121).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { HrOnboardingScreen } from "@/features/onboarding/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Onboarding" };

export default async function HrOnboardingPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Onboarding" />
      <PageMain>
        {can("onboarding.manage", "onboarding.it", "onboarding.view") ? (
          <HrOnboardingScreen
            csrfToken={session.csrfToken}
            manages={can("onboarding.manage")}
            organization={session.organization.name}
            canSettings={holdsForAllBranches(session.permissions, "onboarding.manage")}
          />
        ) : (
          <>
            <PageHeader title="Onboarding" />
            <NoAccess what="onboarding" />
          </>
        )}
      </PageMain>
    </>
  );
}
