// Settings · Email templates (IMP-136; Integrations.dc.html "Email templates", placed under
// Settings because there is no Integrations page yet). All-branch organization.settings.manage
// only; the API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { EmailTemplatesScreen } from "@/features/notifications/screens";
import { SETTINGS_TABS } from "@/features/notifications/settings-tabs";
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
        <PageHeader title="Settings" description="Edit the subject and opening line of the emails the portal sends." />
        {manages ? (
          <>
            <TabLinks label="Settings sections" tabs={SETTINGS_TABS} current="email-templates" />
            <EmailTemplatesScreen csrfToken={session.csrfToken} organization={session.organization.name} />
          </>
        ) : (
          <NoAccess what="email templates" />
        )}
      </PageMain>
    </>
  );
}
