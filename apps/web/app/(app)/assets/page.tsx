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
        <PageHeader
          title="Asset inventory"
          description="Company devices, who holds them and their warranty. Loss or damage is recorded with a note and handled by HR case by case; nothing is deducted from pay. Licences and maintenance wait for the asset policy."
        />
        {can("assets.view", "assets.manage") ? (
          <AssetInventoryScreen
            csrfToken={session.csrfToken}
            canManage={can("assets.manage")}
            today={businessDate(session.organization.timezone)}
          />
        ) : (
          <NoAccess what="the asset inventory" />
        )}
      </PageMain>
    </>
  );
}
