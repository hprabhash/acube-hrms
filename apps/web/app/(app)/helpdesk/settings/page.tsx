// Help desk settings (BR-HELP-001; IMP-117, IMP-118): the SLA targets, the reopen window and the
// due-soon threshold. Holders of organization.settings.manage change them; the queues' handlers
// read them (the API's rule, IMP-117).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { HelpdeskSettingsScreen } from "@/features/helpdesk/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Help desk settings" };

const HANDLERS = ["helpdesk.it.handle", "helpdesk.hr.handle", "helpdesk.payroll.handle", "helpdesk.facilities.handle"];

export default async function HelpdeskSettingsPage() {
  const { session, can, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Help desk settings" />
      <PageMain>
        {can("organization.settings.manage", ...HANDLERS) ? (
          <HelpdeskSettingsScreen csrfToken={session.csrfToken} manages={canAll("organization.settings.manage")} />
        ) : (
          <>
            <PageHeader title="Help desk settings" />
            <NoAccess what="the help desk settings" />
          </>
        )}
      </PageMain>
    </>
  );
}
