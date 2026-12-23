// The company's Privacy notice (Z-92f; owner decision D-48; KL-100; IMP-377): its own text, read by everyone
// signed in; until it is supplied the page says so. The product supplies no legal wording.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
import { LegalTextScreen } from "@/features/legal/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Privacy notice" };

export default async function PrivacyRoute() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Privacy notice" />
      <PageMain>
        <PageHeader title="Privacy notice" description={`${session.organization.name}'s own text, supplied by the company.`} />
        <LegalTextScreen csrfToken={session.csrfToken} kind="privacy" />
      </PageMain>
    </>
  );
}
