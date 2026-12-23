"use client";
// Year-to-date figures (Z-43e; owner decision D-37; IMP-356): for a company starting mid-year,
// payroll brings in each person's pay and tax of the tax year paid by the earlier system, from April
// through a month. Later runs add them to what ACUBE paid, so TDS, the HRA exemption, PF for 80C and
// professional tax see the whole year. Checked whole and saved whole, once per person and tax year.
import type { ApiClient, Schemas } from "@acube/api-client";
import { CsvImport } from "@/components/app/csv-import";
import { call } from "@/lib/api-result";

export const YTD_IMPORT_TEMPLATE =
  "employee_code,tax_year,paid_through,months_paid,gross,taxable,tds,employee_pf,professional_tax,hra,basic,half_year_gross\n" +
  "EMP/0042,2026,2026-08,5,500000.00,450000.00,20000.00,18000.00,1000.00,100000.00,200000.00,500000.00\n";

export const importYearToDate = (api: ApiClient, csv: string, save: boolean) =>
  call<Schemas["EmployeeImportResult"]>(() => api.POST("/ytd-imports", { body: { csv, save } }));

export function YearToDateImport({ api }: { api: ApiClient }) {
  return (
    <CsvImport
      id="ytd-import"
      title="Import year-to-date figures"
      intro={
        <>
          For a company starting part way through the tax year: fill in the template, one person a row,
          with what the earlier system paid from April through the last month it ran. The tax year is
          the year it starts in (2026 for 2026-27); the month is YYYY-MM; amounts are in rupees. Gross,
          taxable pay and TDS are required; PF, professional tax, HRA, basic and the gross of the
          professional-tax half-year are optional. Each person&apos;s figures are imported once a tax
          year, and not for a month ACUBE has already run. The file is checked first, and saved only
          when every row is right.
        </>
      }
      template={YTD_IMPORT_TEMPLATE}
      templateName="year-to-date-template.csv"
      noun="people"
      one="person"
      run={(csv, save) => importYearToDate(api, csv, save)}
    />
  );
}
