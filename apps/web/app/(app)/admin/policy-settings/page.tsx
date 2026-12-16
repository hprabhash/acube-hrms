// Admin › Policy settings (IMP-152; owner directives of 2026-12-16: every policy default editable,
// versioned with its source, and lockable by an org admin). For all-branch holders of a settings
// permission: an org admin sees every area, an owner sees theirs. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { PolicySettingsScreen } from "@/features/policy-settings/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Policy settings" };

const OWNERS = [
  "organization.settings.manage",
  "attendance.manage",
  "leave.manage",
  "payroll.settings.manage",
  "exits.manage",
  "onboarding.manage",
  "projects.master.manage",
];

export default async function PolicySettingsRoute() {
  const { session } = await pageSession();
  const may = OWNERS.some((code) => holdsForAllBranches(session.permissions, code));
  return (
    <>
      <AppHeader title="Policy settings" />
      <PageMain>
        <PageHeader title="Policy settings" description="Every company rule, its current version and source, and whether an org admin has locked it." />
        {may ? (
          <PolicySettingsScreen csrfToken={session.csrfToken} timeZone={session.organization.timezone} />
        ) : (
          <NoAccess what="policy settings" />
        )}
      </PageMain>
    </>
  );
}