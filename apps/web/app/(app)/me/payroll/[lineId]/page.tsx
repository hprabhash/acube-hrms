// One of my payslips (PAY-008; Payslips.dc.html): every earning and deduction.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyPayslipScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Payslip" };

export default async function MyPayslipPage({ params }: { params: Promise<{ lineId: string }> }) {
  const { session } = await pageSession();
  const { lineId } = await params;
  return (
    <>
      <AppHeader title="Payslip" />
      <PageMain>
        <MyPayslipScreen csrfToken={session.csrfToken} lineId={lineId} organization={session.organization.name} />
      </PageMain>
    </>
  );
}