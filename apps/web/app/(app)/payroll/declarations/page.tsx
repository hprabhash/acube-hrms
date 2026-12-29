// Tax declarations (TAX-001, TAX-003; IMP-106; Declarations.dc.html): everyone's declaration for
// the tax year. Readable with the salary codes or payroll.runs.manage, whose computing reads them
// (the API's rule); salary managers change someone else's, payroll settings set the window.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { TaxDeclarationsScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Tax declarations" };

export default async function TaxDeclarationsPage() {
  const { session, canAll } = await pageSession();
  const canRead = canAll(
    "payroll.salary.view",
    "payroll.salary.manage",
    "payroll.runs.manage",
  );
  return (
    <>
      <AppHeader title="Tax declarations" />
      <PageMain>
        {canRead ? (
          <TaxDeclarationsScreen
            csrfToken={session.csrfToken}
            canChange={canAll("payroll.salary.manage")}
            canWindow={canAll("payroll.settings.manage")}
            selfId={session.employee?.id ?? null}
            canExport={canAll("payroll.declarations.export")}
          />
        ) : (
          <>
            <PageHeader title="Tax declarations" />
            <NoAccess what="tax declarations" />
          </>
        )}
      </PageMain>
    </>
  );
}
