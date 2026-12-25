// Admin › Integrations (IMP-151; ADM-001; Integrations.dc.html L1161-1184). The matrix (L85) gives
// it to all-branch organization.settings.manage holders inside the company, not to the design's
// platform superadmin (IMP-074); the API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { IntegrationsScreen } from "@/features/integrations/screens";
import { INTEGRATIONS_TABS } from "@/features/notifications/settings-tabs";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Integrations" };

export default async function IntegrationsRoute() {
  const { session } = await pageSession();
  const manages = holdsForAllBranches(session.permissions, "organization.settings.manage");
  return (
    <>
      <AppHeader title="Integrations" />
      <PageMain>
        <PageHeader title="Integrations" description="What the portal connects to, as it is today, and the emails it sends."
          tabs={manages ? <TabLinks label="Integrations sections" tabs={INTEGRATIONS_TABS} current="integrations" /> : undefined}
        />
        {manages ? (
          <>
            <IntegrationsScreen csrfToken={session.csrfToken} />
          </>
        ) : (
          <NoAccess what="integrations" />
        )}
      </PageMain>
    </>
  );
}