// Payroll › Statutory filings (IMP-179; IMP-178 API; owner decision 2026-12-16 item 25 and F5;
// PAY-009; Statutory.dc.html): the ECR and the ESI and PT registers of approved runs and the Form 130
// Part B/C draft, each marked "Verify before filing". All-branch run managers only; the API checks
// again and audits every file.
import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain, buttonClass } from "@/components/app/kit";
import { StatutoryFilingsScreen } from "@/features/payroll/statutory-outputs";
import { FilingTrackerScreen } from "@/features/payroll/filing-tracker";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Statutory filings" };

export default async function StatutoryFilingsPage() {
  const { session } = await pageSession();
  const all = (code: string) => holdsForAllBranches(session.permissions, code);
  const may = all("payroll.runs.manage");
  return (
    <>
      <AppHeader title="Statutory filings" />
      <PageMain>
        <PageHeader
          title="Statutory filings"
          description="PF, ESI, professional tax, LWF and TDS filings with their due dates and the challans recorded; the EPF ECR and the ESI and professional tax registers of each approved payroll run, and a Form 130 Part B/C draft for each employee. Every file is a draft to verify with your CA before filing; making one is recorded in the audit log."
          actions={
            may ? (
              <Link className={buttonClass} href="/payroll/settings/statutory-outputs">
                Output settings
              </Link>
            ) : undefined
          }
        />
        {may && all("payroll.filings.export") && (
          // Z-28e (KL-157): the filing tracker, for those who make the files.
          <FilingTrackerScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} canRecord />
        )}
        {may ? (
          <StatutoryFilingsScreen
            csrfToken={session.csrfToken}
            today={businessDate(session.organization.timezone)}
            canExport={all("payroll.filings.export")}
          />
        ) : (
          <NoAccess what="statutory filings" />
        )}
      </PageMain>
    </>
  );
}