// Settings · Organisation (IMP-175; owner decision 2026-12-16 item 28, BR-ORG-002; Settings.dc.html
// "Company profile"): the company's legal details for organisation settings viewers; the org admin
// (all-branch organization.settings.manage) changes them. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { LegalDetailsScreen } from "@/features/organization/legal-details";
import { EmployeeIdsScreen } from "@/features/organization/employee-ids";
import { SettingsWrap } from "@/features/notifications/settings-sections";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";
import { SettingsHeader } from "@/features/policy-settings/settings-header";

export const metadata: Metadata = { title: "Organisation settings" };

export default async function OrganisationSettingsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Organisation" />
      <PageMain>
        <SettingsHeader
          description={`The legal details of ${session.organization.name}.`}
          csrfToken={session.csrfToken}
          timeZone={session.organization.timezone}
          glance={holdsForAllBranches(session.permissions, "organization.settings.manage")}
          auditLog={holdsForAllBranches(session.permissions, "audit.view")}
        />
        {/* The Settings section library beside the section (UX-B-035; Settings.dc.html `st-wrap`). */}
        <SettingsWrap current={holdsForAllBranches(session.permissions, "organization.settings.manage") ? "organisation" : null}>
          {can("organization.settings.view") || can("organization.settings.manage") ? (
            <div className="grid gap-5">
              <LegalDetailsScreen csrfToken={session.csrfToken} />
              {/* Z-41a (D-32): the employee ID prefix and the next code. */}
              <EmployeeIdsScreen csrfToken={session.csrfToken} canChange={holdsForAllBranches(session.permissions, "organization.settings.manage")} />
            </div>
          ) : (
            <NoAccess what="the legal details" />
          )}
        </SettingsWrap>
      </PageMain>
    </>
  );
}
