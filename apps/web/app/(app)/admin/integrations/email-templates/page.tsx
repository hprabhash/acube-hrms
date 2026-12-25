// Admin › Integrations › Email templates (IMP-136, moved here by IMP-151; Integrations.dc.html
// "Email templates"). All-branch organization.settings.manage only; the API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { EmailTemplatesScreen } from "@/features/notifications/screens";
import { INTEGRATIONS_TABS } from "@/features/notifications/settings-tabs";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Email templates" };

export default async function EmailTemplatesPage() {
  const { session } = await pageSession();
  const manages = holdsForAllBranches(session.permissions, "organization.settings.manage");
  return (
    <>
      <AppHeader title="Email templates" />
      <PageMain>
        <PageHeader title="Integrations" description="What the portal connects to, as it is today, and the emails it sends."
          tabs={manages ? <TabLinks label="Integrations sections" tabs={INTEGRATIONS_TABS} current="email-templates" /> : undefined}
        />
        {manages ? (
          <>
            <EmailTemplatesScreen csrfToken={session.csrfToken} organization={session.organization.name} />
          </>
        ) : (
          <NoAccess what="email templates" />
        )}
      </PageMain>
    </>
  );
}