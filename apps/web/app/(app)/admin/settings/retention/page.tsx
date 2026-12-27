// Settings · Data retention (IMP-186; owner decision 2026-12-16 F7, amending item 18; BR-DATA-001):
// how long each data category is kept, off by default, for all-branch organisation settings viewers;
// the org admin (all-branch organization.settings.manage) changes them. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { RetentionSettingsScreen } from "@/features/privacy/screens";
import { SettingsWrap } from "@/features/notifications/settings-sections";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";
import { SettingsHeader } from "@/features/policy-settings/settings-header";

export const metadata: Metadata = { title: "Data retention" };

export default async function RetentionSettingsRoute() {
  const { session } = await pageSession();
  const manage = holdsForAllBranches(session.permissions, "organization.settings.manage");
  const view = manage || holdsForAllBranches(session.permissions, "organization.settings.view");
  return (
    <>
      <AppHeader title="Data retention" />
      <PageMain>
        <SettingsHeader
          description={`How long ${session.organization.name} keeps each kind of record.`}
          csrfToken={session.csrfToken}
          timeZone={session.organization.timezone}
          glance={manage}
          auditLog={holdsForAllBranches(session.permissions, "audit.view")}
        />
        {/* The Settings section library beside the section (UX-B-035; Settings.dc.html `st-wrap`). */}
        <SettingsWrap current={manage ? "retention" : null}>
          {view ? <RetentionSettingsScreen csrfToken={session.csrfToken} canManage={manage} /> : <NoAccess what="the data retention settings" />}
        </SettingsWrap>
      </PageMain>
    </>
  );
}
