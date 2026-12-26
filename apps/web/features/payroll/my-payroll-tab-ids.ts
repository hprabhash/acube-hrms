// My payroll's tab ids, read by the server page (which tab to open) and by the client tab strip.
// Kept out of the "use client" modules, so the server reads the list itself.
export const MY_PAYROLL_TABS = ["overview", "slips", "decl", "proofs", "stmt"] as const;
export type MyPayrollTab = (typeof MY_PAYROLL_TABS)[number];
