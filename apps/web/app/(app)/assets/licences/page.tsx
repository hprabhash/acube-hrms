// Assets › Software licences (Z-37b; owner decision D-27 (6); KL-95): licences with seats given to
// people and an expiry warning. Asset viewers and IT read the licences of the branches their grant
// covers; IT adds them and gives and releases seats. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AssetTabs } from "@/features/assets/inventory";
import { AssetTabsScreen, LicenceListScreen } from "@/features/assets/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Software licences" };

export default async function LicencesPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Software licences" />
      <PageMain>
        <PageHeader
          title="Software licences"
          description="Licences the company buys, the seats given to people and when each expires. IT is warned before a licence expires."
          // The count pills come from the asset summary (UX-E-101), which only an asset reader may ask for.
          tabs={can("assets.view", "assets.manage") ? <AssetTabsScreen csrfToken={session.csrfToken} current="licences" /> : <AssetTabs current="licences" />}
        />
        {can("assets.view", "assets.manage") ? (
          <LicenceListScreen
            csrfToken={session.csrfToken}
            canManage={can("assets.manage")}
            today={businessDate(session.organization.timezone)}
          />
        ) : (
          <NoAccess what="software licences" />
        )}
      </PageMain>
    </>
  );
}
