// Assets › Labels (Z-37d; owner decision D-27 (10); KL-95): a printable sheet of device labels, each
// with the tag and a QR code that opens the device's page. Asset viewers and IT.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AssetLabelsScreen } from "@/features/assets/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Asset labels" };

export default async function AssetLabelsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Asset labels" />
      <PageMain>
        <PageHeader
          title="Asset labels"
          description="Print labels to stick on devices. Scanning a label opens the device's page for someone signed in with asset access."
        />
        {can("assets.view", "assets.manage") ? (
          <AssetLabelsScreen csrfToken={session.csrfToken} />
        ) : (
          <NoAccess what="the asset inventory" />
        )}
      </PageMain>
    </>
  );
}
