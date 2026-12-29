// Settings · security (15-01-c1; ORG-003), in the Settings section library for all-branch
// organisation settings managers (IMP-136; UX-B-035, Settings.dc.html `st-wrap`).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { SecuritySettingsScreen } from "@/features/organization/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Settings" />
      <PageMain>
        {/* The screen draws the header card, with the stats it has read (UX-B-035). */}
        {can("organization.settings.view") ? (
          <SecuritySettingsScreen
            csrfToken={session.csrfToken}
            canManage={can("organization.settings.manage")}
            timeZone={session.organization.timezone}
            description={`Security settings for ${session.organization.name}.`}
            sections={holdsForAllBranches(session.permissions, "organization.settings.manage")}
            // The audit log is for an all-branch reader; the API refuses a branch-limited grant (IMP-065).
            auditLog={holdsForAllBranches(session.permissions, "audit.view")}
          />
        ) : (
          <>
            <PageHeader title="Settings" description={`Security settings for ${session.organization.name}.`} />
            <NoAccess what="settings" />
          </>
        )}
      </PageMain>
    </>
  );
}
