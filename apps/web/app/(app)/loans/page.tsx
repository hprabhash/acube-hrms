// Loans and gratuity (LOAN-001, LOAN-002; IMP-109; Loans.dc.html, employee view): what the
// signed-in employee can borrow, a plan from the API's quote, their requests and loans. Anyone
// with an employee record; the API answers 409 no_employee_record otherwise.
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { PageMain } from "@/components/app/kit";
import { MyLoansScreen } from "@/features/payroll/screens";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Loans & gratuity" };

export default async function LoansPage() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Loans & gratuity" />
      <PageMain>
        <MyLoansScreen csrfToken={session.csrfToken} />
      </PageMain>
    </>
  );
}