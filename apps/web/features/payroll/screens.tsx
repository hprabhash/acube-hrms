"use client";
// Client entry points for payroll; each gets the session's CSRF token.
import { useMemo } from "react";
import { createApiClient } from "@acube/api-client";
import { MyDeclaration } from "./declaration";
import { MyTaxProofs } from "./my-tax-proofs";
import { MyTaxStatement } from "./tax-statement";
import { TaxProofVerification } from "./tax-proof-verification";
import { MyLoans } from "./loans";
import { PayrollLoans } from "./payroll-loans";
import { PayrollReimbursements } from "./payroll-reimbursements";
import { MyReimbursements } from "./reimbursements";
import { TaxDeclarations } from "./declarations";
import { MyPayroll, MyPayslips } from "./payslips";
import { PayrollReports } from "./payroll-reports";
import { PayrollRunPage } from "./run";
import { PayrollRuns } from "./runs";
import { PayrollSettlements, SettlementPage } from "./settlements";
import { SalaryStructures } from "./salary";
import { SalaryImport } from "./salary-import";
import { YearToDateImport } from "./ytd-import";
import { PayrollSettings } from "./settings";
import { MySalaryTab, MyYtdTab } from "./my-salary-ytd";
import { MyForm16Tab } from "./my-tax-certificates";
import { MyAdvanceTab } from "./loans";

function useApi(csrfToken?: string) {
  return useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
}

export function PayrollRunsScreen({ csrfToken, canManage, today }: { csrfToken: string; canManage: boolean; today: string }) {
  return <PayrollRuns api={useApi(csrfToken)} canManage={canManage} today={today} />;
}

export function PayrollRunScreen({
  csrfToken,
  runId,
  canManage,
  canApprove,
  canExportBankAdvice,
  canExportReports,
  canManageAttendance = false,
}: {
  csrfToken: string;
  runId: string;
  canManage: boolean;
  canApprove: boolean;
  canExportBankAdvice: boolean;
  canExportReports: boolean;
  canManageAttendance?: boolean;
}) {
  return (
    <PayrollRunPage
      api={useApi(csrfToken)}
      runId={runId}
      canManage={canManage}
      canApprove={canApprove}
      canExportBankAdvice={canExportBankAdvice}
      canExportReports={canExportReports}
      canManageAttendance={canManageAttendance}
    />
  );
}

/** Full-and-final settlements beside the runs (IMP-126b). */
export function PayrollSettlementsScreen({ csrfToken, canManage, today }: { csrfToken: string; canManage: boolean; today: string }) {
  return <PayrollSettlements api={useApi(csrfToken)} canManage={canManage} today={today} />;
}

export function SettlementScreen({
  csrfToken,
  runId,
  canManage,
  canApprove,
  canBank,
  canExportBankAdvice,
}: {
  csrfToken: string;
  runId: string;
  canManage: boolean;
  canApprove: boolean;
  canBank: boolean;
  canExportBankAdvice: boolean;
}) {
  return (
    <SettlementPage
      api={useApi(csrfToken)}
      runId={runId}
      canManage={canManage}
      canApprove={canApprove}
      canBank={canBank}
      canExportBankAdvice={canExportBankAdvice}
    />
  );
}

export function MyPayrollScreen({ csrfToken, today }: { csrfToken: string; today?: string }) {
  return <MyPayroll api={useApi(csrfToken)} today={today} />;
}

export function MyDeclarationScreen({ csrfToken }: { csrfToken: string }) {
  return <MyDeclaration api={useApi(csrfToken)} />;
}

export function TaxDeclarationsScreen({
  csrfToken,
  ...rest
}: {
  csrfToken: string;
  canChange: boolean;
  canWindow: boolean;
  selfId: string | null;
  canExport?: boolean;
}) {
  return <TaxDeclarations api={useApi(csrfToken)} {...rest} />;
}

/** The Payslips tab (UX-D-001): the library and the selected payslip; `lineId` is the deep link's month. */
export function MyPayslipsScreen({ csrfToken, lineId, organization }: { csrfToken: string; lineId?: string; organization: string }) {
  return <MyPayslips api={useApi(csrfToken)} lineId={lineId} organization={organization} />;
}
export function PayrollSettingsScreen({ csrfToken, canManage }: { csrfToken: string; canManage: boolean }) {
  return <PayrollSettings api={useApi(csrfToken)} canManage={canManage} />;
}

export function YearToDateImportScreen({ csrfToken }: { csrfToken: string }) {
  return <YearToDateImport api={useApi(csrfToken)} />;
}

export function SalaryImportScreen({ csrfToken }: { csrfToken: string }) {
  return <SalaryImport api={useApi(csrfToken)} />;
}

export function SalaryStructuresScreen({ csrfToken, canManage }: { csrfToken: string; canManage: boolean }) {
  return <SalaryStructures api={useApi(csrfToken)} canManage={canManage} />;
}

export function PayrollReportsScreen({
  csrfToken,
  canRuns,
  canSalary,
  canExport,
  today,
}: {
  csrfToken: string;
  canRuns: boolean;
  canSalary: boolean;
  canExport: boolean;
  today: string;
}) {
  return <PayrollReports api={useApi(csrfToken)} canRuns={canRuns} canSalary={canSalary} canExport={canExport} today={today} />;
}

export function MyLoansScreen({ csrfToken }: { csrfToken: string }) {
  return <MyLoans api={useApi(csrfToken)} />;
}

export function PayrollLoansScreen({ csrfToken, canManage, selfId, canExport = false }: { csrfToken: string; canManage: boolean; selfId: string | null; canExport?: boolean }) {
  return <PayrollLoans api={useApi(csrfToken)} canManage={canManage} selfId={selfId} canExport={canExport} />;
}

export function MyReimbursementsScreen({ csrfToken }: { csrfToken: string }) {
  return <MyReimbursements api={useApi(csrfToken)} />;
}

export function PayrollReimbursementsScreen({
  csrfToken,
  canManage,
  canSettings,
  canReadTypes,
  selfId,
  canExport = false,
}: {
  csrfToken: string;
  canManage: boolean;
  canSettings: boolean;
  canReadTypes: boolean;
  selfId: string | null;
  canExport?: boolean;
}) {
  return (
    <PayrollReimbursements api={useApi(csrfToken)} canManage={canManage} canSettings={canSettings} canReadTypes={canReadTypes} selfId={selfId} canExport={canExport} />
  );
}

/** The employee's Proofs tab (TAX-002; IMP-138). */
export function MyTaxProofsScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  return <MyTaxProofs api={useApi(csrfToken)} today={today} />;
}

/** The employee's tax statement (PAY-012; IMP-385). */
export function MyTaxStatementScreen({ csrfToken }: { csrfToken: string }) {
  return <MyTaxStatement api={useApi(csrfToken)} />;
}

/** My payroll's Salary and YTD tabs (UX-D-014). */
export function MySalaryScreen({ csrfToken, today, former = false }: { csrfToken: string; today: string; former?: boolean }) {
  return <MySalaryTab api={useApi(csrfToken)} today={today} vpf={!former} />;
}
export function MyYtdScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  return <MyYtdTab api={useApi(csrfToken)} today={today} />;
}
/** My payroll's Advance tab (UX-D-014, UX-D-020; D-81 (3)). */
export function MyAdvanceScreen({ csrfToken }: { csrfToken: string }) {
  return <MyAdvanceTab api={useApi(csrfToken)} />;
}
/** My payroll's Form 16 tab (UX-D-014; D-81 (4)): the issued certificates. */
export function MyForm16Screen({ csrfToken, today }: { csrfToken: string; today: string }) {
  return <MyForm16Tab api={useApi(csrfToken)} today={today} />;
}

/** Payroll's proof verification (TAX-002; IMP-138). */
export function TaxProofVerificationScreen({ csrfToken, ...rest }: { csrfToken: string; canDecide: boolean; canPush: boolean; selfId: string | null; today: string }) {
  return <TaxProofVerification api={useApi(csrfToken)} {...rest} />;
}