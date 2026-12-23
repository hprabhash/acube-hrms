"use client";
// Opening leave balances (Z-43d; owner decision D-37; IMP-355): HR fills in the template, one balance
// a row, and the server checks every row with the rules of adjusting a balance before anything is
// credited: the person by code within HR's leave access and never oneself, whole or half days, a
// leave type by code that takes adjustments. A person has one opening balance a leave type and year.
import type { ApiClient, Schemas } from "@acube/api-client";
import { CsvImport } from "@/components/app/csv-import";
import { call } from "@/lib/api-result";

export const OPENING_IMPORT_TEMPLATE =
  "employee_code,leave_type,year,days,reason\n" +
  "EMP/0042,CL,2026,4.5,Carried over from the old system\n" +
  "EMP/0042,EL,2026,12,\n";

export const importOpeningBalances = (api: ApiClient, csv: string, save: boolean) =>
  call<Schemas["EmployeeImportResult"]>(() => api.POST("/leave-opening-imports", { body: { csv, save } }));

export function OpeningLeaveImport({ api }: { api: ApiClient }) {
  return (
    <CsvImport
      id="leave-opening-import"
      title="Import opening balances"
      intro={
        <>
          Fill in the template, one balance a row, up to 1,000 at a time. Each row names the person by
          employee code, the leave type by its code, the leave year and the days to bring in, in whole
          or half days. A person has one opening balance for each leave type and year, so a file can&apos;t
          be imported twice. Compensatory off and optional holidays can&apos;t be imported. The reason is
          optional. The file is checked first, and saved only when every row is right.
        </>
      }
      template={OPENING_IMPORT_TEMPLATE}
      templateName="leave-opening-balances-template.csv"
      noun="balances"
      one="balance"
      run={(csv, save) => importOpeningBalances(api, csv, save)}
    />
  );
}
