// Payroll › Statutory filings (IMP-179; IMP-178 API; owner decision 2026-12-16 item 25 and F5;
// PAY-009; Statutory.dc.html): the ECR and the ESI and PT registers of approved runs and the Form 130
// Part B/C draft, each marked "Verify before filing". All-branch run managers only; the API checks
// again and audits every file.
import type { Metadata } from "next";
import Link from "next/link";
import { FileText, Settings } from "lucide-react";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { buttonClass, cardClass } from "@/components/app/classes";
import { cn } from "@/lib/utils";
import { StatutoryFilingsScreen } from "@/features/payroll/statutory-outputs";
import { ComplianceCalendarScreen, FilingTrackerScreen } from "@/features/payroll/filing-tracker";
import { TaxCertificatesScreen } from "@/features/payroll/tax-certificates";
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
              <>
                <Link className={buttonClass} href="/payroll/settings/statutory-outputs">
                  <Settings aria-hidden="true" className="size-4" />
                  Output settings
                </Link>
                {/* UX-D-038 (Statutory.dc.html L2256; D-80 (10)): the tax year's due dates as an .ics file. */}
                {all("payroll.filings.export") && (
                  <ComplianceCalendarScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
                )}
              </>
            ) : undefined
          }
        />
        {may && all("payroll.filings.export") && (
          // Z-28e (KL-157): the filing tracker, for those who make the files. UX-D-037 (Statutory.dc.html
          // L1040 .np21): the filings on the left; on the right the Form 130 card and "This month's
          // challans" from the tracker's own filings; one column below 1100px.
          <FilingTrackerScreen
            csrfToken={session.csrfToken}
            today={businessDate(session.organization.timezone)}
            canRecord
            side={
              <section aria-labelledby="form130-card-h" className={cn(cardClass, "grid gap-2 px-5 py-4")}>
                <h2 id="form130-card-h" className="flex items-center gap-2 text-[15px] font-semibold text-ac-fg">
                  <FileText aria-hidden="true" className="size-4 text-ac-primary" />
                  Form 130 (Form 16)
                </h2>
                <p className="text-[13px] text-ac-fg-2">
                  A Part B/C draft for each employee and tax year, made from approved payroll runs. Verify each with your CA before you issue it.
                  Issue the signed certificate from the income-tax portal below; the employee downloads it from My payroll.
                </p>
                <div className="flex flex-wrap gap-2">
                  <a href="#form-130" className={cn(buttonClass, "w-fit")}>
                    Go to the drafts
                  </a>
                  <a href="#certificates" className={cn(buttonClass, "w-fit")}>
                    Issue certificates
                  </a>
                </div>
              </section>
            }
          />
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
        {/* UX-D-014 (D-81 (4)): the issued Form 16 / Form 130 of each employee. */}
        {may && all("payroll.filings.export") && <TaxCertificatesScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />}
      </PageMain>
    </>
  );
}