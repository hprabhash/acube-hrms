"use client";
// The salary import (Z-43c; owner decision D-37; IMP-354): payroll fills in the template, one
// revision a row, and the server checks every row with the rules of recording one salary before
// anything is saved: the person by code and never oneself, the date on or after joining, the CTC
// split by an active structure named in the row, a reason.
import type { ApiClient, Schemas } from "@acube/api-client";
import { CsvImport } from "@/components/app/csv-import";
import { call } from "@/lib/api-result";

export const SALARY_IMPORT_TEMPLATE =
  "employee_code,effective_from,annual_ctc,structure,reason\n" +
  "EMP/0042,2024-04-01,1200000.00,Standard,Opening salary\n" +
  "EMP/0042,2025-04-01,1320000.00,Standard,Annual revision\n";

export const importSalaries = (api: ApiClient, csv: string, save: boolean) =>
  call<Schemas["EmployeeImportResult"]>(() => api.POST("/salary-imports", { body: { csv, save } }));

export function SalaryImport({ api }: { api: ApiClient }) {
  return (
    <CsvImport
      id="salary-import"
      title="Import salaries"
      intro={
        <>
          Fill in the template, one salary revision a row, up to 1,000 at a time. Each row names the
          person by employee code, the date the salary starts, the annual CTC in rupees, an active
          salary structure by name, and why. A date can&apos;t be before the person joined, or one
          already recorded. The CTC is split by the structure, as when you record one. The file is
          checked first, and saved only when every row is right. You can&apos;t import your own salary.
        </>
      }
      template={SALARY_IMPORT_TEMPLATE}
      templateName="salary-import-template.csv"
      noun="salaries"
      one="salary"
      run={(csv, save) => importSalaries(api, csv, save)}
    />
  );
}
