// Audit log (15-03; AUD-001): the company's append-only record of changes. Needs audit.view
// for all branches; the API refuses a branch-limited grant (IMP-065). The design's "Active sessions"
// action opens who is signed in now, the Users & roles tab (IMP-216; Z-09d, KL-90).
import type { Metadata } from "next";
import Link from "next/link";
import { Users } from "lucide-react";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { buttonClass } from "@/components/app/classes";
import { AuditScreen } from "@/features/activity/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Audit log" };

export default async function AuditPage() {
  const { session, can } = await pageSession();
  const title = "Audit log";
  const description = `Every recorded security and administrative change in ${session.organization.name}.`;
  const actions = can("users.view") ? (
    <Link href="/admin/users?tab=sessions" className={buttonClass}>
      <Users aria-hidden="true" className="size-4" />
      Active sessions
    </Link>
  ) : undefined;
  return (
    <>
      <AppHeader title="Audit log" />
      <PageMain>
        {/* The log draws the header, so Export log sits beside Active sessions (UX-B-040). */}
        {can("audit.view") ? (
          <AuditScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} canExport={can("audit.export")} canSeeRetention={can("organization.settings.view") || can("organization.settings.manage")} header={{ title, description, actions }} />
        ) : (
          <>
            <PageHeader title={title} description={description} actions={actions} />
            <NoAccess what="the audit log" />
          </>
        )}
      </PageMain>
    </>
  );
}
