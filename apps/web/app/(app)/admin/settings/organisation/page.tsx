// Settings · Organisation (IMP-175; owner decision 2026-12-16 item 28, BR-ORG-002; Settings.dc.html
// "Company profile"): the company's legal details for organisation settings viewers; the org admin
// (all-branch organization.settings.manage) changes them. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import { LegalDetailsScreen } from "@/features/organization/legal-details";
import { EmployeeIdsScreen } from "@/features/organization/employee-ids";
import { SETTINGS_TABS } from "@/features/notifications/settings-tabs";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Organisation settings" };

export default async function OrganisationSettingsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Organisation" />
      <PageMain>
        <PageHeader title="Settings" description={`The legal details of ${session.organization.name}.`}
          tabs={holdsForAllBranches(session.permissions, "organization.settings.manage") && <TabLinks label="Settings sections" tabs={SETTINGS_TABS} current="organisation" />}
        />
        {can("organization.settings.view") || can("organization.settings.manage") ? (
          <div className="grid gap-5">
            <LegalDetailsScreen csrfToken={session.csrfToken} />
            {/* Z-41a (D-32): the employee ID prefix and the next code. */}
            <EmployeeIdsScreen csrfToken={session.csrfToken} canChange={holdsForAllBranches(session.permissions, "organization.settings.manage")} />
          </div>
        ) : (
          <NoAccess what="the legal details" />
        )}
      </PageMain>
    </>
  );
}
