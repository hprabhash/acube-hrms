// My payroll (PAY-008, PAY-012, X-28; Payslips.dc.html): my payslips once a month is marked
// paid, and my income-tax declaration (TAX-001, IMP-106: ?tab=decl).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain, TabLinks } from "@/components/app/kit";
import {
  MyDeclarationScreen,
  MyPayrollScreen,
} from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Payroll" };

export default async function MyPayrollPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await pageSession();
  const tab = (await searchParams).tab === "decl" ? "decl" : "payslips";
  return (
    <>
      <AppHeader title="Payroll" />
      <PageMain>
        <PageHeader
          title="Payroll"
          description="Your payslips, the income tax deducted this tax year and your tax declaration."
        />
        <TabLinks
          label="My payroll"
          current={tab}
          tabs={[
            { id: "payslips", label: "Payslips", href: "/me/payroll" },
            { id: "decl", label: "Declaration", href: "/me/payroll?tab=decl" },
          ]}
        />
        {tab === "decl" ? (
          <MyDeclarationScreen csrfToken={session.csrfToken} />
        ) : (
          <MyPayrollScreen csrfToken={session.csrfToken} />
        )}
      </PageMain>
    </>
  );
}
