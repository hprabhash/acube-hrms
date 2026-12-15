// Reimbursements (CLM-001; IMP-113; Reimbursements.dc.html, employee and manager views): the
// signed-in employee's claims and tax-free balances, and the claims they approve. Anyone with an
// employee record; the API answers 409 no_employee_record otherwise.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyReimbursementsScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Reimbursements" };

export default async function ReimbursementsPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Reimbursements" />
      <PageMain>
        <MyReimbursementsScreen csrfToken={session.csrfToken} />
      </PageMain>
    </>
  );
}
