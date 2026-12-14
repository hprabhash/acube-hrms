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
  await expect(main.getByLabel("Month")).toHaveValue("0190a0a0-0000-7000-8000-000000001703");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reports-register.png`, fullPage: true });

  for (const [tab, check, shot] of [
    ["Cost by department", main.getByRole("rowheader", { name: "No department" }), "department"],
    ["Salary structure", main.getByRole("rowheader", { name: /Nithya Raman/ }), "structure"],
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
  await expect(main.getByRole("heading", { name: "Payslip for November 2026" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("28½ of 30 (1½ loss of pay)")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-payslip.png`, fullPage: true });
});
