"use client";
// My payroll's tab strip (UX-D-014; Payslips.dc.html L2548) with its two counts (D-70): the payslips
// of the latest tax year (the year the library opens on) on Payslips, and the proofs still to send
// on Proofs (none for a former employee, who has no Proofs tab). Each count appears once its list
// is read; a list that cannot be read leaves its tab without a chip.
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { TabLinks } from "@/components/app/kit";
import { myPayslips } from "./payroll-client";
import { taxYearOf } from "./payroll-logic";
import { myTaxProofs } from "./tax-proofs-client";
import { proofsToDo } from "./tax-proofs-logic";
import type { MyPayrollTab } from "./my-payroll-tab-ids";

export function MyPayrollTabs({ api, current, former }: { api: ApiClient; current: MyPayrollTab; former: boolean }) {
  const [slips, setSlips] = useState(0);
  const [proofs, setProofs] = useState(0);
  useEffect(() => {
    let live = true;
    void myPayslips(api).then((r) => {
      if (!live || r.kind !== "ok" || r.data.length === 0) return;
      const latest = Math.max(...r.data.map((s) => taxYearOf(s.period)));
      setSlips(r.data.filter((s) => taxYearOf(s.period) === latest).length);
    });
    if (!former)
      void myTaxProofs(api).then((r) => {
        if (live && r.kind === "ok") setProofs(proofsToDo(r.data));
      });
    return () => {
      live = false;
    };
  }, [api, former]);
  return (
    <TabLinks
      label="My payroll"
      current={current}
      tabs={[
        { id: "overview", label: "Overview", icon: "gauge" as const, href: "/me/payroll" },
        { id: "slips", label: "Payslips", icon: "file" as const, href: "/me/payroll?tab=slips", ...(slips ? { count: slips } : {}) },
        // UX-D-014 (L2548): the salary in force and the tax year's paid months.
        { id: "sal", label: "Salary", icon: "layers" as const, href: "/me/payroll?tab=sal" },
        { id: "ytd", label: "YTD", icon: "chart" as const, href: "/me/payroll?tab=ytd" },
        { id: "decl", label: "Declaration", icon: "receipt" as const, href: "/me/payroll?tab=decl" },
        // Z-27f: a former employee's read-only access has no proofs to send: their tab is not shown.
        ...(former ? [] : [{ id: "proofs", label: "Proofs", icon: "upload" as const, href: "/me/payroll?tab=proofs", ...(proofs ? { count: proofs } : {}) }]),
        { id: "stmt", label: "Tax statement", icon: "audit" as const, href: "/me/payroll?tab=stmt" },
        // UX-D-014 (D-81 (4)): the issued Form 16 / Form 130, a former employee's too.
        { id: "f16", label: "Form 16", icon: "folder" as const, href: "/me/payroll?tab=f16" },
        // UX-D-014, UX-D-020 (D-81 (3)): the salary advance; not for a former employee.
        ...(former ? [] : [{ id: "adv", label: "Advance", icon: "wallet" as const, href: "/me/payroll?tab=adv" }]),
      ]}
    />
  );
}
