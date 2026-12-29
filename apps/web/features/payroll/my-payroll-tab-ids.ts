// My payroll's tab ids, read by the server page (which tab to open) and by the client tab strip.
// Kept out of the "use client" modules, so the server reads the list itself.
// UX-D-014: Salary and YTD after Payslips, Form 16 and Advance after the tax statement (Payslips.dc.html L2548).
export const MY_PAYROLL_TABS = ["overview", "slips", "sal", "ytd", "decl", "proofs", "stmt", "f16", "adv"] as const;
export type MyPayrollTab = (typeof MY_PAYROLL_TABS)[number];
