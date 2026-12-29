import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Payroll runs, a run's four tabs, a person's pay, the employee's payroll page and a payslip
// at every size and theme (Payroll.dc.html, Payslips.dc.html; IMP-081): layout and
// accessibility over e2e/mock-api.mjs data with a very long name and branch, a hold, a
// joiner with half-day loss of pay and every statutory row. Behaviour is covered by the
// component tests and the API's integration tests.
const EVIDENCE = "../../.project/implementation/evidence/payroll";
const RUN = "0190a0a0-0000-7000-8000-000000001701";
const PAID_RUN = "0190a0a0-0000-7000-8000-000000001702";

test("payroll runs and a run", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "November 2026", exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("link", { name: "Diwali bonus · November 2026" })).toBeVisible();
  if (info.project.name.startsWith("desktop"))
    await expect(page.getByRole("navigation").getByRole("link", { name: "Payroll runs" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-runs.png`, fullPage: true });

  await page.goto(`/payroll/runs/${RUN}`);
  await expect(main.getByRole("heading", { name: "November 2026 payroll" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("1 problem to fix before you can approve")).toBeVisible();
  await expect(main.getByRole("button", { name: /Approve and lock/ })).toBeDisabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-review.png`, fullPage: true });

  await main.getByRole("tab", { name: /Employees/ }).click();
  await expect(main.getByRole("button", { name: /^Venkataraghavan.*open pay$/ })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-employees.png`, fullPage: true });

  await main.getByRole("tab", { name: /This month's changes/ }).click();
  await expect(main.getByText("Performance bonus (earning)")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-changes.png`, fullPage: true });
  await main.getByRole("button", { name: "Add one-time pay" }).click();
  await expect(page.getByRole("dialog", { name: "Add one-time pay" }).getByLabel("Component", { exact: true })).toBeVisible();
  await expectClean(page);
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await main.getByRole("button", { name: "Arrears 1" }).click();
  await expect(main.getByRole("table", { name: "Arrears" }).getByRole("cell", { name: "₹2,500 a month × 2 months (Sep 2026 to Oct 2026)" })).toBeVisible();
  await expectClean(page);
  await main.getByRole("button", { name: "Variance vs Oct" }).click();
  await expect(main.getByRole("table", { name: "Causes of the change" }).getByRole("cell", { name: "Loss of pay and part months" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-variance.png`, fullPage: true });

  await main.getByRole("tab", { name: /Statutory/ }).click();
  await expect(main.getByRole("rowheader", { name: "Income tax deducted (TDS)" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-statutory.png`, fullPage: true });
});

test("a paid run offers its register, journal and bank advice", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto(`/payroll/runs/${PAID_RUN}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "October 2026 payroll" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("button", { name: "Register (CSV download)" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Journal (CSV download)" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Bank advice (CSV download)" })).toBeVisible();
  await expect(main.getByText("Locked", { exact: true })).toBeVisible();
  // UX-D-023 (D-80 (11)): the reference and the attendance lock in the header's metadata.
  await expect(main.getByText("PR-2026-10-01")).toBeVisible();
  await expect(main.getByText("Attendance locked 29 Oct 2026")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-paid-run.png`, fullPage: true });
});

// Payroll reports (PayrollReports.dc.html; IMP-102): each tab at every size and theme.
test("payroll reports", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/reports");
  const main = page.getByRole("main");
  await expect(main.getByRole("rowheader", { name: /Venkataraghavan/ })).toBeVisible({ timeout: 15_000 });
  // UX-D-031: the month is a segment of radios; the latest approved run (the Diwali bonus) is chosen.
  await expect(main.getByRole("radiogroup", { name: "Month" }).getByRole("radio", { name: /^Diwali bonus/ })).toHaveAttribute("aria-checked", "true");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reports-register.png`, fullPage: true });
  // UX-D-032 (D-81 (2)): Schedule email opens with the person's schedule of the report on screen.
  await main.getByRole("button", { name: "Schedule email" }).click();
  const schedule = page.getByRole("dialog", { name: "Schedule email: Salary register" });
  await expect(schedule.getByText("Emailed on the 2nd of each month. Next on 2 Jan 2027.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reports-schedule.png`, fullPage: true });
  await schedule.getByRole("button", { name: "Cancel" }).click();

  for (const [tab, check, shot] of [
    ["Cost by department", main.getByRole("rowheader", { name: "No department" }), "department"],
    ["Salary structure", main.getByRole("rowheader", { name: /Nithya Raman/ }), "structure"],
    ["Tax declarations", main.getByRole("region", { name: "Tax declarations", exact: true }).getByRole("rowheader", { name: /Venkataraghavan/ }), "declarations"],
    ["Year to date", main.getByRole("table", { name: /Year to date: Venkataraghavan/ }), "ytd"],
    ["Gratuity liability", main.getByRole("rowheader", { name: /Nithya Raman/ }), "gratuity"],
  ] as const) {
    await main.getByRole("tab", { name: tab }).click();
    await expect(check).toBeVisible({ timeout: 15_000 });
    await expectClean(page);
    await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reports-${shot}.png`, fullPage: true });
  }
});
test("my payroll and a payslip", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/payroll");
  const main = page.getByRole("main");
  await expect(main.getByText("November 2026 · net pay")).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("list", { name: "Net pay by month" }).getByRole("listitem")).toHaveCount(8);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-payroll.png`, fullPage: true });

  await main.getByRole("link", { name: "View payslip" }).click();
  // UX-D-001: the deep link opens the Payslips tab with the month selected in the library.
  await expect(main.getByRole("heading", { name: "Payslip · November 2026" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("navigation", { name: "Payslips" }).getByRole("link", { name: /^November 2026/ })).toHaveAttribute("aria-current", "page");
  await expect(main.getByText("28½ of 30 (1½ loss of pay)")).toBeVisible();
  // UX-D-006: the footer's three actions, Email to me among them.
  await expect(main.getByRole("group", { name: "Payslip actions" }).getByRole("button")).toHaveText(["Print", "Email to me", "Download PDF"]);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-payslip.png`, fullPage: true });

  // UX-D-013: Ask payroll opens the help desk's form preset to the payroll team.
  await page.route("**/api/v1/me/tickets", (route) => route.fulfill({ json: { kpis: { open: 0, waitingOnMe: 0, resolvedThisYear: 0, averageResolutionHours: null }, data: [] } }));
  await main.getByRole("link", { name: "Ask payroll" }).click();
  const form = page.getByRole("dialog", { name: "Raise a ticket" });
  await expect(form.getByRole("radio", { name: "Payroll" })).toHaveAttribute("aria-checked", "true", { timeout: 15_000 });
  await expectClean(page);
});

// Tax declarations (IMP-106): the employee's Declaration tab, its six steps and the regime
// cards (Payslips.dc.html "decl"), and payroll's list with the sheet (Declarations.dc.html).
test("my tax declaration", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/payroll?tab=decl");
  const main = page.getByRole("main");
  await expect(main.getByRole("radio", { name: /New regime/ })).toContainText("₹26,000", { timeout: 15_000 });
  await expect(main.getByText("Limit reached. Extra amounts won't reduce tax.")).toBeVisible();
  // UX-D-021: beside the regime, the PF contribution payroll recorded.
  await expect(main.getByRole("region", { name: "PF contribution" }).getByRole("listitem").and(main.locator("[aria-current]"))).toContainText("Capped at the wage ceiling");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-declaration.png`, fullPage: true });
  for (const [step, check, shot] of [
    ["Other deductions", "Interest on education loan", "other"],
    ["House rent", "Exempt (lowest of the three)", "rent"],
    ["Previous employer", "Not applicable.", "previous"],
  ] as const) {
    await main.getByRole("navigation", { name: "Declaration sections" }).getByRole("button", { name: new RegExp(step) }).click();
    await expect(main.getByText(check, { exact: true })).toBeVisible();
    if (shot === "other") {
      // Z-21: health insurance, NPS and the higher-limit flags.
      await expect(main.getByLabel("Health insurance for yourself, spouse and children amount")).toHaveValue("25000");
      await expect(main.getByLabel("Your own NPS contribution amount")).toBeVisible();
      await expect(main.getByRole("checkbox", { name: "A parent covered is a senior citizen" })).not.toBeChecked();
    }
    if (shot === "rent") {
      // Z-21e: the Form 124 particulars, the saved PAN masked.
      await expect(main.getByLabel("Landlord's address")).toHaveValue("14 Fictional Street, Chennai 600001");
      await expect(main.getByText("Saved: •••••4321K. Type a new PAN to replace it.")).toBeVisible();
      await expect(main.getByText("Form 124 asks for the landlord's PAN: your rent is above ₹1,00,000 a year.")).toBeVisible();
    }
    await expectClean(page);
    await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-declaration-${shot}.png`, fullPage: true });
  }
});

test("payroll's tax declarations", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/declarations");
  const main = page.getByRole("main");
  await expect(main.getByRole("rowheader", { name: /Venkataraghavan/ })).toBeVisible({ timeout: 15_000 });
  if (info.project.name.startsWith("desktop"))
    await expect(page.getByRole("navigation").getByRole("link", { name: "Tax declarations" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-declarations.png`, fullPage: true });

  await main.getByRole("button", { name: /^Venkataraghavan.*open declaration$/ }).click();
  const sheet = page.getByRole("dialog", { name: /Venkataraghavan/ });
  await expect(sheet.getByText("Children's tuition fees")).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-declarations-sheet.png` });
  await sheet.getByRole("button", { name: "Change declaration" }).click();
  await expect(sheet.getByLabel("Reason (shown in the audit log)")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-declarations-change.png` });
});

// Loans and advances (IMP-109; Loans.dc.html): the employee's page with every loan status and
// the request form, and payroll's requests and active loans with the long name.
test("loans and advances", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/loans");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Loan history" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Plan a loan" }).getByText("₹10,000")).toBeVisible();
  await expect(main.getByRole("region", { name: "Estimate for an exit date" }).getByText("Estimated gratuity")).toBeVisible();
  if (info.project.name.startsWith("desktop"))
    await expect(page.getByRole("navigation").getByRole("link", { name: "Loans & gratuity" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-loans.png`, fullPage: true });
  await main.getByRole("region", { name: "What you can borrow" }).getByRole("button", { name: "Request loan" }).click();
  const form = page.getByRole("dialog", { name: "Request an advance or loan" });
  await form.getByRole("button", { name: "Submit request" }).click();
  await expect(form.getByText("Purpose is required.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-loans-request.png` });
  await page.keyboard.press("Escape");
  // Z-25a: a loan's repayment schedule.
  await main.getByRole("button", { name: /^Repayment schedule of / }).first().click();
  const schedule = page.getByRole("dialog", { name: /^Repayment schedule of / });
  await expect(schedule.getByRole("table", { name: "Repayment schedule" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-loans-schedule.png` });
  await page.keyboard.press("Escape");

  await page.goto("/payroll/loans");
  await expect(main.getByRole("table", { name: "Loan requests" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Active loans" }).getByText("Settling next run")).toBeVisible();
  // UX-D-021 (D-78 (4)): voluntary PF requests, decided by the same approvers.
  const vpf = main.getByRole("region", { name: "Voluntary PF requests" });
  await expect(vpf).toContainText("0% → 15% of basic");
  await expect(vpf.getByRole("button", { name: /^Approve voluntary PF for Venkataraghavan/ })).toBeVisible();
  await expect(vpf).toContainText("Approved from Nov 2026");
  if (info.project.name.startsWith("desktop"))
    await expect(page.getByRole("navigation").getByRole("link", { name: "Loans & advances" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-payroll-loans.png`, fullPage: true });
  await main.getByRole("button", { name: /^Reject loan for Venkataraghavan/ }).click();
  await expect(page.getByRole("dialog", { name: "Reject this request?" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-payroll-loans-reject.png` });
});

// Reimbursements (IMP-113; Reimbursements.dc.html): the claims the payroll person approves, their
// own claims with the tax-free balances, a record, the claim form's checks, and payroll's view
// with its policy, over claims in every status and a very long name.
test("reimbursements", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/reimbursements");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Team claims" })).toBeVisible({ timeout: 15_000 });
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").locator('a[href="/reimbursements"]')).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reimbursements-team.png`, fullPage: true });

  await main.getByRole("tab", { name: "My claims" }).click();
  await expect(main.getByRole("table", { name: "Your claims" })).toBeVisible();
  await expect(main.getByRole("region", { name: /^Your tax-free benefits/ }).getByRole("button", { name: "Claim Fuel & vehicle upkeep, ₹6,400 left" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reimbursements.png`, fullPage: true });
  await main.getByRole("button", { name: "Open RC-2026-006" }).click();
  const sheet = page.getByRole("dialog", { name: "Hotel stay" });
  await expect(sheet.getByText("Book through the travel desk for stays of more than one night.")).toBeVisible();
  await expect(sheet.getByText("Bill missing")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reimbursements-sheet.png` });
  await page.keyboard.press("Escape");
  await main.getByRole("button", { name: "New claim" }).click();
  const form = page.getByRole("dialog", { name: "New reimbursement claim" });
  // Clicked, so the pointer rests on the primary button while axe runs: its dark hover keeps
  // AA contrast (KL-107, IMP-114).
  await form.getByRole("button", { name: "Submit claim" }).click();
  await expect(form.getByText("Claim type is required.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reimbursements-form.png` });
  await page.keyboard.press("Escape");

  await page.goto("/payroll/reimbursements");
  await expect(main.getByRole("table", { name: "Claims to verify" })).toBeVisible({ timeout: 15_000 });
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").locator('a[href="/payroll/reimbursements"]')).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-payroll-reimbursements.png`, fullPage: true });
  await main.getByRole("button", { name: "Reject RC-2026-019" }).click();
  await expect(page.getByRole("dialog", { name: "Reject this claim?" })).toBeVisible();
  await expectClean(page);
  await page.keyboard.press("Escape");
  await main.getByRole("tab", { name: "Policy" }).click();
  await expect(main.getByRole("table", { name: "Business expenses" })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-payroll-reimbursements-policy.png`, fullPage: true });
  await main.getByRole("button", { name: "Edit Hotel stay" }).click();
  await expect(page.getByRole("dialog", { name: "Edit claim type" })).toBeVisible();
  await expectClean(page);
});