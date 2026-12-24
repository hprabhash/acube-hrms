// Assets › Accessories (IMP-169; IMP-168 API; owner decision 2026-12-16 item 16, AST-007):
// accessories kept as countable stock and issued to people. Asset viewers and IT (all branches)
// read it; IT adds, corrects and issues. The API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AccessoryStockScreen } from "@/features/assets/accessory-screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Accessories" };

export default async function AccessoriesPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Accessories" />
      <PageMain>
        <PageHeader
          title="Accessories"
          description="Mice, headsets, chargers and the like, counted in stock and issued to people. Loss or damage is recorded with a note and handled by HR case by case; nothing is deducted from pay."
        />
        {canAll("assets.view", "assets.manage") ? (
          <AccessoryStockScreen
            csrfToken={session.csrfToken}
            canManage={canAll("assets.manage")}
          />
        ) : (
          <NoAccess what="accessories" />
        )}
      </PageMain>
    </>
  );
}