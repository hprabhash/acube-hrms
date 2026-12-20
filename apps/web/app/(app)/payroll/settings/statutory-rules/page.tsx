// Payroll › Settings › Statutory rules (Z-20; owner decision D-10; BR-PAY-001; PayrollSettings.dc.html,
// the "Statutory component" tabs): every statutory value with its date, source and reliability tag.
// The payroll settings holder adds versions; a payroll adviser confirms and locks them. Both need the
// permission for all branches; the API checks again.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { StatutoryRulesScreen } from "@/features/payroll/statutory-rules";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Statutory rules" };

export default async function StatutoryRulesPage() {
  const { session } = await pageSession();
  const all = (code: string) => holdsForAllBranches(session.permissions, code);
  const may = all("payroll.settings.manage") || all("payroll.statutory.confirm");
  return (
    <>
      <AppHeader title="Statutory rules" />
      <PageMain>
        <PageHeader
          title="Statutory rules"
          description="EPF, ESI, professional tax, labour welfare fund, gratuity, bonus and income tax: each value with its date, source and reliability. Owner-approved; a payroll adviser confirms and locks them."
        />
        {may ? <StatutoryRulesScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} /> : <NoAccess what="statutory rules" />}
      </PageMain>
    </>
  );
}
