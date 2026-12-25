// Settings · Privacy and acceptable use (Z-92f; owner decision D-48; KL-100; IMP-377): the company's
// own texts, edited by an org admin for all branches (organization.settings.manage); the legal policy
// area, versioned and lockable. Others get no access. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { LegalSettingsScreen } from "@/features/legal/screens";
import { SettingsWrap } from "@/features/notifications/settings-sections";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Privacy and acceptable use" };

export default async function LegalSettingsRoute() {
  const { session } = await pageSession();
  const manage = holdsForAllBranches(session.permissions, "organization.settings.manage");
  return (
    <>
      <AppHeader title="Privacy and acceptable use" />
      <PageMain>
        <PageHeader title="Settings" description={`The privacy notice and acceptable use policy of ${session.organization.name}.`} />
        {/* The Settings section library beside the section (UX-B-035; Settings.dc.html `st-wrap`). */}
        <SettingsWrap current={manage ? "legal" : null}>
          {manage ? <LegalSettingsScreen csrfToken={session.csrfToken} /> : <NoAccess what="the privacy and acceptable use texts" />}
        </SettingsWrap>
      </PageMain>
    </>
  );
}
