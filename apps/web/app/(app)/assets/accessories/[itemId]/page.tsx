// One accessory (IMP-169; AST-007, AST-005): its stock, who holds it, issues and returns.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageMain } from "@/components/app/kit";
import { AccessoryScreen } from "@/features/assets/accessory-screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Accessory" };

export default async function AccessoryItemPage({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  const { session, canAll } = await pageSession();
  const { itemId } = await params;
  return (
    <>
      <AppHeader title="Accessory" />
      <PageMain>
        {canAll("assets.view", "assets.manage") ? (
          <AccessoryScreen
            csrfToken={session.csrfToken}
            itemId={itemId}
            canManage={canAll("assets.manage")}
            today={businessDate(session.organization.timezone)}
          />
        ) : (
          <NoAccess what="accessories" />
        )}
      </PageMain>
    </>
  );
}