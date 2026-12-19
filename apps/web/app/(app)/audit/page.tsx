// Audit log (15-03; AUD-001): the company's append-only record of changes. Needs audit.view
// for all branches; the API refuses a branch-limited grant (IMP-065).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AuditScreen } from "@/features/activity/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Audit log" };

export default async function AuditPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Audit log" />
      <PageMain>
        <PageHeader title="Audit log" description={`Every recorded security and administrative change in ${session.organization.name}.`} />
        {can("audit.view") ? <AuditScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} canExport={can("audit.export")} /> : <NoAccess what="the audit log" />}
      </PageMain>
    </>
  );
}
