// One device (11-02; AST-003): its details, handovers and returns, with the asset directory beside
// it from 900px (UX-E-109).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { AssetScreen } from "@/features/assets/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Device" };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.slice(0, 100) : undefined);

export default async function AssetDevicePage({
  params,
  searchParams,
}: {
  params: Promise<{ assetId: string }>;
  searchParams: Promise<{ q?: string | string[]; category?: string | string[] }>;
}) {
  const { session, can } = await pageSession();
  const { assetId } = await params;
  // The asset directory beside the device keeps its search and category across devices (UX-E-109).
  const sp = await searchParams;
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
            directory={{ q: one(sp.q), category: one(sp.category) }}
          />
        ) : (
          <NoAccess what="the asset inventory" />
        )}
      </PageMain>
    </>
  );
}
