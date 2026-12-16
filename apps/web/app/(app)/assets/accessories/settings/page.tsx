// Assets › Accessories › Settings (IMP-169; IMP-168 API; owner decision 2026-12-16 item 16,
// BR-AST-001): the editable categories and the low-stock mark. Changed by IT (all-branch
// assets.manage), read by asset viewers; versioned and lockable through Admin › Policy settings.
// The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AccessorySettingsScreen } from "@/features/assets/accessory-screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Accessory settings" };

export default async function AccessorySettingsPage() {
  const { session } = await pageSession();
  const all = (code: string) => holdsForAllBranches(session.permissions, code);
  const canManage = all("assets.manage");
  const may = canManage || all("assets.view");
  return (
    <>
      <AppHeader title="Accessory settings" />
      <PageMain>
        <PageHeader
          title="Accessory settings"
          description="The categories accessories are filed under, and when stock is marked low. Provisional defaults until the company confirms them."
        />
        {may ? (
          <AccessorySettingsScreen csrfToken={session.csrfToken} canManage={canManage} />
        ) : (
          <NoAccess what="accessory settings" />
        )}
      </PageMain>
    </>
  );
}