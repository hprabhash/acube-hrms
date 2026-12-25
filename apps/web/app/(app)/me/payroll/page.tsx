// My payroll (PAY-008, PAY-012, X-28; Payslips.dc.html): my payslips once a month is marked
// paid, my income-tax declaration (TAX-001, IMP-106: ?tab=decl) and my investment proofs
// (TAX-002, IMP-138: ?tab=proofs) and the tax statement (IMP-385: ?tab=stmt, after Proofs, L2548).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import {
  MyDeclarationScreen,
  MyPayrollScreen,
  MyTaxProofsScreen,
  MyTaxStatementScreen,
} from "@/features/payroll/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Payroll" };

const TABS = ["payslips", "decl", "proofs", "stmt"] as const;

export default async function MyPayrollPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await pageSession();
  const asked = (await searchParams).tab;
  // Z-27f: a former employee's read-only access has no proofs to send: their tab is not shown.
  const former = session.formerAccessUntil != null;
  const tab = TABS.find((t) => t === asked && !(former && t === "proofs")) ?? "payslips";
  return (
    <>
      <AppHeader title="Payroll" />
      <PageMain>
        <PageHeader
          title="Payroll"
          description="Your payslips, the income tax deducted this tax year, your tax declaration and its proofs."
          tabs={<TabLinks
          label="My payroll"
          current={tab}
          tabs={[
            { id: "payslips", label: "Payslips", icon: "file" as const, href: "/me/payroll" },
            { id: "decl", label: "Declaration", icon: "receipt" as const, href: "/me/payroll?tab=decl" },
            ...(former ? [] : [{ id: "proofs", label: "Proofs", icon: "upload" as const, href: "/me/payroll?tab=proofs" }]),
            { id: "stmt", label: "Tax statement", icon: "audit" as const, href: "/me/payroll?tab=stmt" },
          ]}
        />}
        />
        {tab === "decl" ? (
          <MyDeclarationScreen csrfToken={session.csrfToken} />
        ) : tab === "stmt" ? (
          <MyTaxStatementScreen csrfToken={session.csrfToken} />
        ) : tab === "proofs" ? (
          <MyTaxProofsScreen
            csrfToken={session.csrfToken}
            today={businessDate(session.organization.timezone)}
          />
        ) : (
          <MyPayrollScreen csrfToken={session.csrfToken} />
        )}
      </PageMain>
    </>
  );
}
