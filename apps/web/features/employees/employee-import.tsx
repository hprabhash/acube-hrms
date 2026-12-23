"use client";
// The employee import (Z-43a; owner decisions D-37 and D-32 (2); IMP-351): HR fills in the template,
// one person a row, and the server checks every row with the rules of adding an employee before
// anything is saved. Given employee codes are kept exactly; blank ones are issued. Passwords are
// never imported: people set their own when they activate.
import type { ApiClient, Schemas } from "@acube/api-client";
import { CsvImport } from "@/components/app/csv-import";
import { call } from "@/lib/api-result";

export const EMPLOYEE_IMPORT_TEMPLATE =
  "employee_code,first_name,middle_name,last_name,preferred_name,work_email,mobile_phone,birth_date,gender,joining_date,status,employment_type,contract_ends,branch_code,department,designation,reporting_manager_code\n" +
  "EMP/0042,Kavya,,Rao,,kavya.rao@company.example,+91 98400 12345,1992-03-14,female,2024-04-01,active,full_time,,HQ,Engineering,Engineer,\n" +
  ",Ravi,,Kumar,,ravi.kumar@company.example,,1995-07-02,male,2024-05-01,probation,fixed_term,2025-04-30,HQ,Engineering,Engineer,EMP/0042\n";

export const importEmployees = (api: ApiClient, csv: string, save: boolean) =>
  call<Schemas["EmployeeImportResult"]>(() => api.POST("/employee-imports", { body: { csv, save } }));

export function EmployeeImport({ api }: { api: ApiClient }) {
  return (
    <CsvImport
      id="employee-import"
      title="Import employees"
      intro={
        <>
          Fill in the template, one person a row, up to 1,000 at a time. First and last name, joining
          date, branch code, department and designation are required. Leave the employee code blank to
          issue the next one, or give the code the person already has to keep it. A reporting manager
          is someone already here or on an earlier row. The file is checked first, and saved only when
          every row is right. Passwords are never imported: people set their own when they activate.
        </>
      }
      template={EMPLOYEE_IMPORT_TEMPLATE}
      templateName="employee-import-template.csv"
      noun="people"
      run={(csv, save) => importEmployees(api, csv, save)}
    />
  );
}
