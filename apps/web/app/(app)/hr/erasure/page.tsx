// HR › Data erasure (IMP-186; owner decision 2026-12-16 F7; BR-DATA-001): a former employee's
// non-statutory personal data, erased on request once another HR person approves.
// employees.erasure.manage for all branches (the API's rule; it checks again).
import type { Metadata } from "next";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { ErasureScreen } from "@/features/privacy/screens";
import { holdsForAllBranches } from "@/lib/grant-scope";
import { pageSession } from "@/lib/page-access";

export const metadata: Metadata = { title: "Data erasure" };

export default async function ErasureRoute() {
  const { session } = await pageSession();
  return (
    <>
      <AppHeader title="Data erasure" />
      <PageMain>
        {holdsForAllBranches(session.permissions, "employees.erasure.manage") ? (
          <ErasureScreen csrfToken={session.csrfToken} />
        ) : (
          <>
            <PageHeader title="Data erasure" />
            <NoAccess what="data erasure" />
          </>
        )}
      </PageMain>
    </>
  );
}
