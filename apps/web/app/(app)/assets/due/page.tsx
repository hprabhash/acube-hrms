// Assets › Due dates (Z-37c; owner decision D-27 (8); KL-95): devices whose warranty ends or that
// are due to be replaced. Asset viewers and IT read the devices of the branches their grant covers.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AssetDueScreen } from "@/features/assets/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Warranty and refresh due" };

export default async function AssetDuePage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Warranty and refresh due" />
      <PageMain>
        <PageHeader
          title="Warranty and refresh due"
          description="Plan renewals and replacements: devices whose warranty ends or whose refresh date comes within the window you choose."
        />
        {can("assets.view", "assets.manage") ? (
          <AssetDueScreen
            csrfToken={session.csrfToken}
            today={businessDate(session.organization.timezone)}
          />
        ) : (
          <NoAccess what="the asset inventory" />
        )}
      </PageMain>
    </>
  );
}
