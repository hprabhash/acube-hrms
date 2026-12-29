// My payroll (PAY-008, PAY-012, X-28; Payslips.dc.html): the overview of my pay (the default), my
// payslips once a month is marked paid (?tab=slips: the library and the selected payslip, UX-D-001),
// my income-tax declaration (TAX-001, IMP-106: ?tab=decl), my investment proofs (TAX-002, IMP-138:
// ?tab=proofs) and the tax statement (IMP-385: ?tab=stmt, after Proofs, L2548).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import {
  MyDeclarationScreen,
  MyPayrollScreen,
  MyPayslipsScreen,
  MySalaryScreen,
  MyTaxProofsScreen,
  MyAdvanceScreen,
  MyForm16Screen,
  MyTaxStatementScreen,
  MyYtdScreen,
} from "@/features/payroll/screens";
import { businessDate, pageSession } from "@/lib/page-access";
import { MyPayrollHeader } from "./payroll-header";
import { MY_PAYROLL_TABS } from "@/features/payroll/my-payroll-tab-ids";

export const metadata: Metadata = { title: "Payroll" };

export default async function MyPayrollPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await pageSession();
  const asked = (await searchParams).tab;
  // Z-27f: a former employee's read-only access has no proofs to send: their tab is not shown.
  const former = session.formerAccessUntil != null;
  // UX-D-014: nor an advance to ask for.
  const tab = MY_PAYROLL_TABS.find((t) => t === asked && !(former && (t === "proofs" || t === "adv"))) ?? "overview";
  return (
    <>
      <AppHeader title="Payroll" />
      <PageMain>
        <MyPayrollHeader current={tab} former={former} csrfToken={session.csrfToken} />
        {tab === "sal" ? (
          <MySalaryScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} former={former} />
        ) : tab === "ytd" ? (
          <MyYtdScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
        ) : tab === "decl" ? (
          <MyDeclarationScreen csrfToken={session.csrfToken} />
        ) : tab === "stmt" ? (
          <MyTaxStatementScreen csrfToken={session.csrfToken} />
        ) : tab === "adv" ? (
          <MyAdvanceScreen csrfToken={session.csrfToken} />
        ) : tab === "f16" ? (
          <MyForm16Screen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
        ) : tab === "proofs" ? (
          <MyTaxProofsScreen
            csrfToken={session.csrfToken}
            today={businessDate(session.organization.timezone)}
          />
        ) : tab === "slips" ? (
          <MyPayslipsScreen csrfToken={session.csrfToken} organization={session.organization.name} />
        ) : (
          <MyPayrollScreen csrfToken={session.csrfToken} today={businessDate(session.organization.timezone)} />
        )}
      </PageMain>
    </>
  );
}
