// My payroll (PAY-008, X-28; Payslips.dc.html): my payslips once a month is marked paid.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageHeader, PageMain } from "@/components/app/kit";
import { MyPayrollScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Payroll" };

export default async function MyPayrollPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Payroll" />
      <PageMain>
        <PageHeader title="Payroll" description="Your payslips and the income tax deducted this tax year." />
        <MyPayrollScreen csrfToken={session.csrfToken} />
      </PageMain>
    </>
  );
}