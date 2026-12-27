import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// My payroll's Salary and YTD tabs (UX-D-014; Payslips.dc.html L1329-1372) at one desktop and one
// mobile size. Layout and accessibility over e2e/mock-api.mjs data; behaviour is covered by the
// component tests (ux-d-014-salary-ytd.test.tsx).
const EVIDENCE = "../../.project/implementation/evidence/payroll";

test("my salary and year to date", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/payroll?tab=sal");
  const main = page.getByRole("main");
  const structure = main.getByRole("table", { name: "Salary structure" });
  await expect(structure).toBeVisible({ timeout: 15_000 });
  await expect(structure.getByRole("row", { name: /Gross pay/ })).toContainText("₹98,333");
  await expect(structure).toContainText("Deductions in your Nov 2026 payslip");
  await expect(main.getByRole("region", { name: "Revision history" })).toContainText("+16.7%");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-salary.png`, fullPage: true });

  await main.getByRole("navigation", { name: "My payroll" }).getByRole("link", { name: "YTD" }).click();
  await expect(main.getByRole("table", { name: "Year-to-date summary, tax year 2026-27" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("8 months paid. Months not paid yet are left empty.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-ytd.png`, fullPage: true });
});
