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
        <PageHeader
          title="Asset requests"
          description="What people have asked IT for. IT moves each request through its stages; there is no approval chain yet."
        />
        {can("assets.view", "assets.manage") ? (
          <AssetRequestsScreen
            csrfToken={session.csrfToken}
            canManage={can("assets.manage")}
            myEmployeeId={session.employee?.id ?? null}
          />
        ) : (
          <NoAccess what="asset requests" />
        )}
      </PageMain>
    </>
  );
}
