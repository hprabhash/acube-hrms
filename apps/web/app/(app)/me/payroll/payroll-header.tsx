"use client";
// The My payroll header card (UX-D-012 to UX-D-014; Payslips.dc.html L1163-1178, L2548-2552): the
// title, the description, "Ask payroll" (opens the help desk's Raise a ticket preset to the payroll
// team, UX-D-013) and the tab strip with the design's icons. Shared by the page and the payslip
// deep link, which opens the Payslips tab. The tax year is chosen in the Payslips library, where its
// months are listed (the design's header "Tax Year" button; the statement keeps its own year).
// D-70: the tabs carry their counts, read in the browser (features/payroll/my-payroll-tabs.tsx).
import Link from "next/link";
import { useMemo } from "react";
import { Mail } from "lucide-react";
import { createApiClient } from "@acube/api-client";
import { buttonClass, PageHeader } from "@/components/app/kit";
import { MyPayrollTabs } from "@/features/payroll/my-payroll-tabs";
import type { MyPayrollTab } from "@/features/payroll/my-payroll-tab-ids";

export function MyPayrollHeader({ current, former, csrfToken }: { current: MyPayrollTab; former: boolean; csrfToken: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return (
    <PageHeader
      title="Payroll"
      description="Your payslips, the income tax deducted this tax year, your tax declaration and its proofs."
      actions={
        <Link href="/helpdesk?raise=payroll" className={buttonClass}>
          <Mail aria-hidden="true" className="size-4" />
          Ask payroll
        </Link>
      }
      tabs={<MyPayrollTabs api={api} current={current} former={former} />}
    />
  );
}
