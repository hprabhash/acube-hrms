// One saved report (IMP-181; RPT-002): run now under the viewer's own access, with an audited
// export; its owner changes, schedules or deletes it.
import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/shell/app-header";
import { NoAccess, PageHeader, PageMain } from "@/components/app/kit";
import { buttonClass } from "@/components/app/classes";
import { SavedReportScreen } from "@/features/reports/screens";
import { pageSession } from "@/lib/page-access";
import { ArrowLeft } from "lucide-react";

export const metadata: Metadata = { title: "Saved report" };

export default async function SavedReportPage({
  params,
}: {
  params: Promise<{ savedReportId: string }>;
}) {
  const { session, can } = await pageSession();
  const { savedReportId } = await params;
  return (
    <>
      <AppHeader title="Saved report" />
      <PageMain>
        <PageHeader
          title="Saved report"
          actions={
            <Link href="/reports/saved" className={buttonClass}>
              <ArrowLeft aria-hidden="true" className="size-4" />
              Saved reports
            </Link>
          }
        />
        {can("reports.view") ? (
          <SavedReportScreen csrfToken={session.csrfToken} id={savedReportId} canExport={can("reports.export")} />
        ) : (
          <NoAccess what="reports" />
        )}
      </PageMain>
    </>
  );
}
