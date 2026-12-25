// Admin › Integrations › Email sending (IMP-172; owner decision 2026-12-16 item 20). All-branch
// organization.settings.manage only (the matrix's org admin, IMP-074); the API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { EmailSendingScreen } from "@/features/integrations/email-sending";
import { INTEGRATIONS_TABS } from "@/features/notifications/settings-tabs";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Email sending" };

export default async function EmailSendingRoute() {
  const { session } = await pageSession();
  const manages = holdsForAllBranches(session.permissions, "organization.settings.manage");
  return (
    <>
      <AppHeader title="Email sending" />
      <PageMain>
        <PageHeader title="Integrations" description="What the portal connects to, as it is today, and the emails it sends."
          tabs={manages ? <TabLinks label="Integrations sections" tabs={INTEGRATIONS_TABS} current="email-sending" /> : undefined}
        />
        {manages ? (
          <>
            <EmailSendingScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
          </>
        ) : (
          <NoAccess what="email sending" />
        )}
      </PageMain>
    </>
  );
}
