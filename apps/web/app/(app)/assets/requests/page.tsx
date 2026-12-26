// Asset requests (11-04; AST-002): requests to IT by stage.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AssetRequestsScreen } from "@/features/assets/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Asset requests" };

export default async function AssetRequestsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Asset requests" />
      <PageMain>
        {/* The header card is drawn by the screen (UX-E-119). */}
        {can("assets.view", "assets.manage") ? (
          <AssetRequestsScreen
            csrfToken={session.csrfToken}
            canManage={can("assets.manage")}
            canExport={can("assets.requests.export")}
            myEmployeeId={session.employee?.id ?? null}
          />
        ) : (
          <>
            <PageHeader title="Asset requests" />
            <NoAccess what="asset requests" />
          </>
        )}
      </PageMain>
    </>
  );
}
