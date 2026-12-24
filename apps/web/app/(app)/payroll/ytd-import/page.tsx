// Payroll runs › Import year-to-date figures (Z-43e; owner decision D-37; IMP-356): the tax year's pay
// and tax paid outside ACUBE, from a CSV file, checked whole and saved whole. For payroll runs
// managers across all branches; the API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { YearToDateImportScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Import year-to-date figures" };

export default async function YearToDateImportPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Import year-to-date figures" />
      <PageMain>
        <PageHeader
          title="Import year-to-date figures"
          description="Bring in this tax year's pay and tax from the system you used before, so later runs deduct the right TDS."
        />
        {canAll("payroll.runs.manage") ? <YearToDateImportScreen csrfToken={session.csrfToken} /> : <NoAccess what="the year-to-date import" />}
      </PageMain>
    </>
  );
}
