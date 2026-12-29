// The payroll runs page's tabs (IMP-126b): the monthly and off-cycle runs, and the full-and-final
// settlements, which the API lists apart from the runs (IMP-125).
import { TabLinks } from "@/components/app/kit";

export function RunsTabs({ current }: { current: "runs" | "settlements" }) {
  return (
    <TabLinks
      label="Payroll runs"
      current={current}
      tabs={[
        { id: "runs", label: "Runs", icon: "wallet" as const, href: "/payroll" },
        { id: "settlements", label: "Settlements", icon: "logout" as const, href: "/payroll/settlements" },
      ]}
    />
  );
}
