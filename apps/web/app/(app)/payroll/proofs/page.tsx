// Proof verification (TAX-002; IMP-138; ProofVerification.dc.html, `/payroll/proofs`): payroll
// verifies each employee's investment proofs, one section at a time. Proofs are personal financial
// data: read with the salary codes (all-branch grants; the API's rule, IMP-137), decided with
// payroll.salary.manage, never on one's own proof. Run managers read verified amounts in runs only.
// "Push to payroll" computes runs again, so it also needs payroll.runs.manage (Z-21g).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { TaxProofVerificationScreen } from "@/features/payroll/screens";
import { businessDate, pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Proof verification" };

export default async function ProofVerificationPage() {
  const { session, canAll } = await pageSession();
  return (
    <>
      <AppHeader title="Proof verification" />
      <PageMain>
        {canAll("payroll.salary.view", "payroll.salary.manage") ? (
          <TaxProofVerificationScreen
            csrfToken={session.csrfToken}
            canDecide={canAll("payroll.salary.manage")}
            canPush={canAll("payroll.salary.manage") && canAll("payroll.runs.manage")}
            selfId={session.employee?.id ?? null}
            today={businessDate(session.organization.timezone)}
          />
        ) : (
          <>
            <PageHeader title="Proof verification" />
            <NoAccess what="tax proofs" />
          </>
        )}
      </PageMain>
    </>
  );
}
