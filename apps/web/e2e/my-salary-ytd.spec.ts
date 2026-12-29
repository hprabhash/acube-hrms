import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// My payroll's Salary and YTD tabs (UX-D-014; Payslips.dc.html L1329-1372) at one desktop and one
// mobile size. Layout and accessibility over e2e/mock-api.mjs data; behaviour is covered by the
// component tests (ux-d-014-salary-ytd.test.tsx).
const EVIDENCE = "../../.project/implementation/evidence/payroll";

test("my salary, year to date, Form 16 and advance", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/payroll?tab=sal");
  const main = page.getByRole("main");
  const structure = main.getByRole("table", { name: "Salary structure" });
  await expect(structure).toBeVisible({ timeout: 15_000 });
  await expect(structure.getByRole("row", { name: /Gross pay/ })).toContainText("₹98,333");
  await expect(structure).toContainText("Deductions in your Nov 2026 payslip");
  await expect(main.getByRole("region", { name: "Revision history" })).toContainText("+16.7%");
  // UX-D-021 (D-78 (4)): voluntary PF, off; choosing 10% shows what it adds.
  const vpf = main.getByRole("region", { name: "Voluntary PF (VPF)" });
  await expect(vpf).toContainText("Off");
  await vpf.getByLabel("Extra contribution").selectOption("10");
  await expect(vpf).toContainText("₹5,000 more a month");
  await expect(vpf.getByRole("button", { name: "Ask payroll" })).toBeEnabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-salary.png`, fullPage: true });

  await main.getByRole("navigation", { name: "My payroll" }).getByRole("link", { name: "YTD" }).click();
  await expect(main.getByRole("table", { name: "Year-to-date summary, tax year 2026-27" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("8 months paid. Months not paid yet are left empty.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-ytd.png`, fullPage: true });

  // UX-D-014 (D-81 (4)): the issued Form 16, a part to download; the year in progress waits.
  await main.getByRole("navigation", { name: "My payroll" }).getByRole("link", { name: "Form 16" }).click();
  const issued = main.getByRole("region", { name: "Form 16 · 2025-26" });
  await expect(issued.getByRole("button", { name: "Download Form 16 Part B for 2025-26" })).toBeEnabled({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Form 130 · 2026-27" })).toContainText("Year in progress");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-form16.png`, fullPage: true });

  // UX-D-014, UX-D-020 (D-81 (3)): the salary advance; the mock's advance is open.
  await main.getByRole("navigation", { name: "My payroll" }).getByRole("link", { name: "Advance" }).click();
  const advance = main.getByRole("region", { name: "Salary advance" });
  await expect(advance).toContainText("You have an advance open.", { timeout: 15_000 });
  // IMP-426: the strip scrolls sideways on a phone; the current tab, its last, is in view.
  await expect(main.getByRole("navigation", { name: "My payroll" }).getByRole("link", { name: "Advance" })).toBeInViewport({ ratio: 0.9 });
  await expect(advance.getByRole("button", { name: "Request an advance" })).toBeDisabled();
  await expect(main.getByRole("region", { name: "Your advances" })).toContainText("LN-2026-014");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-advance.png`, fullPage: true });
});
