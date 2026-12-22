// Assets › Import (Z-37d; owner decisions D-27 (9) and D-37; KL-95): devices from a CSV file,
// checked row by row and saved whole or not at all. IT only; the API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { AssetImportScreen } from "@/features/assets/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Import devices" };

export default async function AssetImportPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Import devices" />
      <PageMain>
        <PageHeader
          title="Import devices"
          description="Add many devices at once from a spreadsheet saved as CSV."
        />
        {can("assets.manage") ? (
          <AssetImportScreen csrfToken={session.csrfToken} />
        ) : (
          <NoAccess what="the asset import" />
        )}
      </PageMain>
    </>
  );
}
