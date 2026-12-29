// Onboarding › Settings (Z-52d; KL-121; IMP-373): the checklist template, the day-one agenda, the
// readiness thresholds and the status on joining, for all-branch holders of onboarding.manage (the
// API's rule for reading and changing them). Versioned and lockable in Admin › Policy settings.
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { buttonClass } from "@/components/app/classes";
import { OnboardingSettingsScreen } from "@/features/onboarding/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Onboarding settings" };

export default async function OnboardingSettingsPage() {
  const { session } = await pageSession();
  const may = holdsForAllBranches(session.permissions, "onboarding.manage");
  return (
    <>
      <AppHeader title="Onboarding" />
      <PageMain>
        <PageHeader
          title="Onboarding settings"
          description="What every new joiner gets: the checklist, the day-one agenda, when the pipeline flags them and their status on joining. Provisional defaults until the company confirms them."
          actions={
            // The same back link as Exit settings (UX-E-310): a button in the header card's actions.
            <Link href="/hr/onboarding" className={buttonClass}>
              <ArrowLeft aria-hidden="true" className="size-4" />
              Back to onboarding
            </Link>
          }
        />
        {may ? <OnboardingSettingsScreen csrfToken={session.csrfToken} /> : <NoAccess what="onboarding settings" />}
      </PageMain>
    </>
  );
}
