// One device (11-02; AST-003): its details, handovers and returns.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { AssetScreen } from "@/features/assets/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Device" };

export default async function AssetDevicePage({
  params,
}: {
  params: Promise<{ assetId: string }>;
}) {
  const { session, can } = await pageSession();
  const { assetId } = await params;
  return (
    <>
      <AppHeader title="Device" />
      <PageMain>
        {can("assets.view", "assets.manage") ? (
          <AssetScreen
            csrfToken={session.csrfToken}
            assetId={assetId}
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
