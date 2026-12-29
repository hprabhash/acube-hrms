// Asset inventory (11-03; AST-001, AST-004; matrix row "Assets"): every device, for all branches.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AssetInventoryScreen } from "@/features/assets/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Asset inventory" };

export default async function AssetInventoryPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Asset inventory" />
      <PageMain>
        {/* The header card with its tabs and actions is drawn by the screen (UX-E-100, 101, 103). */}
        {can("assets.view", "assets.manage") ? (
          <AssetInventoryScreen
            csrfToken={session.csrfToken}
            canManage={can("assets.manage")}
            today={businessDate(session.organization.timezone)}
          />
        ) : (
          <>
            <PageHeader title="Asset inventory" />
            <NoAccess what="the asset inventory" />
          </>
        )}
      </PageMain>
    </>
  );
}
