// Saved reports (IMP-181; RPT-002, owner decision 2026-12-16 item 23): the viewer's own saved
// reports and those shared with a role they hold. Each runs again under the viewer's own access.
import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { buttonClass } from "@/components/app/classes";
import { SavedReportsScreen } from "@/features/reports/screens";
import { pageSession } from "@/lib/page-access";
import { ArrowLeft } from "lucide-react";

export const metadata: Metadata = { title: "Saved reports" };

export default async function SavedReportsPage() {
  const { session, can } = await pageSession();
  return (
    <>
      <AppHeader title="Saved reports" />
      <PageMain>
        <PageHeader
          title="Saved reports"
          description="Reports saved with their period and filters, yours and those shared with your roles. Opening one runs it again, showing only what your access shows."
          actions={
            <Link href="/reports" className={buttonClass}>
              <ArrowLeft aria-hidden="true" className="size-4" />
              All reports
            </Link>
          }
        />
        {can("reports.view") ? (
          <SavedReportsScreen csrfToken={session.csrfToken} />
        ) : (
          <NoAccess what="reports" />
        )}
      </PageMain>
    </>
  );
}
