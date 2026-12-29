// One of my payslips (PAY-008; Payslips.dc.html; UX-D-001): the deep link opens the Payslips tab
// with this month selected in the library and its payslip beside it.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyPayslipsScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";
import { MyPayrollHeader } from "../payroll-header";

export const metadata: Metadata = { title: "Payslip" };

export default async function MyPayslipPage({ params }: { params: Promise<{ lineId: string }> }) {
  const { session } = await pageSession();
  const { lineId } = await params;
  return (
    <>
      <AppHeader title="Payslip" />
      <PageMain>
        <MyPayrollHeader current="slips" former={session.formerAccessUntil != null} csrfToken={session.csrfToken} />
        <MyPayslipsScreen csrfToken={session.csrfToken} lineId={lineId} organization={session.organization.name} />
      </PageMain>
    </>
  );
}
