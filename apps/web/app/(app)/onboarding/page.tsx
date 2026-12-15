// Onboarding, the joiner's own checklist (HR-006; IMP-122 point 9; Onboarding.dc.html "New
// joiner's view"): their items, their people and their first day. Every signed-in user may open
// it; the API answers only for the caller's own onboarding, and the page says when there is none.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyOnboardingScreen } from "@/features/onboarding/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Onboarding" };

export default async function MyOnboardingPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Onboarding" />
      <PageMain>
        <MyOnboardingScreen csrfToken={session.csrfToken} organization={session.organization.name} />
      </PageMain>
    </>
  );
}
