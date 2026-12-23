// Leave policy › Import (Z-43d; owner decision D-37; IMP-355): opening leave balances from a CSV
// file, checked row by row with the rules of adjusting a balance and credited whole or not at all.
// For leave managers; the API checks each person against the caller's branch grant.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { OpeningLeaveImportScreen } from "@/features/leave/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Import opening balances" };

export default async function OpeningLeaveImportPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Import opening balances" />
      <PageMain>
        <PageHeader title="Import opening balances" description="Bring in people's remaining leave from another system, from a spreadsheet saved as CSV." />
        {can("leave.manage") ? <OpeningLeaveImportScreen csrfToken={session.csrfToken} /> : <NoAccess what="the opening balance import" />}
      </PageMain>
    </>
  );
}
