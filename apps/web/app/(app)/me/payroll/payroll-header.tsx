// The My payroll header card (UX-D-012 to UX-D-014; Payslips.dc.html L1163-1178, L2548-2552): the
// title, the description, "Ask payroll" (a help-desk ticket: the help desk routes payroll questions to
// its payroll topic) and the tab strip with the design's icons. Shared by the page and the payslip
// deep link, which opens the Payslips tab. The tax year is chosen in the Payslips library, where its
// months are listed (the design's header "Tax Year" button; the statement keeps its own year).
import Link from "next/link";
import { Mail } from "lucide-react";
import { buttonClass, PageHeader, TabLinks } from "@/components/app/kit";

export const MY_PAYROLL_TABS = ["overview", "slips", "decl", "proofs", "stmt"] as const;
export type MyPayrollTab = (typeof MY_PAYROLL_TABS)[number];

export function MyPayrollHeader({ current, former }: { current: MyPayrollTab; former: boolean }) {
  return (
    <PageHeader
      title="Payroll"
      description="Your payslips, the income tax deducted this tax year, your tax declaration and its proofs."
      actions={
        <Link href="/helpdesk" className={buttonClass}>
          <Mail aria-hidden="true" className="size-[15px]" />
          Ask payroll
        </Link>
      }
      tabs={
        <TabLinks
          label="My payroll"
          current={current}
          tabs={[
            { id: "overview", label: "Overview", icon: "gauge" as const, href: "/me/payroll" },
            { id: "slips", label: "Payslips", icon: "file" as const, href: "/me/payroll?tab=slips" },
            { id: "decl", label: "Declaration", icon: "receipt" as const, href: "/me/payroll?tab=decl" },
            // Z-27f: a former employee's read-only access has no proofs to send: their tab is not shown.
            ...(former ? [] : [{ id: "proofs", label: "Proofs", icon: "upload" as const, href: "/me/payroll?tab=proofs" }]),
            { id: "stmt", label: "Tax statement", icon: "audit" as const, href: "/me/payroll?tab=stmt" },
          ]}
        />
      }
    />
  );
}
