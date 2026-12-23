import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Payroll settings and salary structures at every size and theme (PayrollSettings.dc.html,
// Salary.dc.html; IMP-082): layout and accessibility over e2e/mock-api.mjs data with a long
// structure name, an inactive component and an employee without a salary. Behaviour is
// covered by features/payroll/setup.test.tsx and the API's integration tests.
const EVIDENCE = "../../.project/implementation/evidence/payroll";

test("payroll settings", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/settings");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Salary components" })).toContainText("Notice period recovery", { timeout: 15_000 });
  await expect(main.getByText(/nothing is saved yet/)).toBeVisible();
  // Z-29a (KL-141): the bonus is the leave policy's; this form points there.
  await expect(main.getByText(/maternity medical bonus is set in Leave › Policy/)).toBeVisible();
  // Z-41b: each grade's CTC band.
  await expect(main.getByRole("table", { name: "CTC bands by grade" })).toContainText("₹3,00,000 to ₹4,50,000");
  await expect(main.getByRole("table", { name: "CTC bands by grade" })).toContainText("No band");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
  await main.getByRole("button", { name: "Add component" }).click();
  await expect(page.getByRole("dialog", { name: "Add a salary component" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-add-component.png` });
});

test("salary structures and employees' salaries", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/salary");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: /: components$/ })).toContainText("50% of Basic", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-structures.png`, fullPage: true });
  await main.getByRole("button", { name: "New structure" }).click();
  await expect(page.getByRole("dialog", { name: "New salary structure" })).toBeVisible();
  await expectClean(page);
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  await main.getByRole("tab", { name: "Employees' salaries" }).click();
  await expect(main.getByRole("table", { name: "Employees' salaries" })).toContainText("No salary recorded");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-salaries.png`, fullPage: true });
  await main.getByRole("button", { name: "Revise the salary of Ravi Shankar" }).click();
  await expect(page.getByRole("dialog", { name: "Salary revision for Ravi Shankar" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-revision.png` });
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  // Z-24 (D-16b): the CTC salaries a statutory change would revise.
  await main.getByRole("tab", { name: "After a statutory change" }).click();
  await main.getByRole("button", { name: "Review" }).click();
  await expect(main.getByRole("table", { name: /CTC salaries the change would revise/ })).toContainText("₹46,124");
  await expect(main.getByRole("button", { name: /Revise \d+ salar/ })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-ctc-review.png`, fullPage: true });
});
// Z-43c (IMP-354; D-37): the salary import, linked from Salary structures, fits at each size.
test("the salary import page", async ({ page }, info) => {
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/salary");
  await page.getByRole("main").getByRole("link", { name: "Import salaries" }).click();
  await expect(page).toHaveURL(/\/payroll\/salary\/import$/);
  const section = page.getByRole("region", { name: "Import salaries" });
  await expect(section.getByRole("link", { name: /Download the template/ })).toHaveAttribute("download", "salary-import-template.csv");
  await expect(section.getByLabel("CSV file")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-salary-import.png`, fullPage: true });
});

// Z-43e (IMP-356; D-37): the year-to-date import, linked from Payroll runs, fits at each size.
test("the year-to-date import page", async ({ page }, info) => {
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll");
  await page.getByRole("main").getByRole("link", { name: "Import year-to-date figures" }).click();
  await expect(page).toHaveURL(/\/payroll\/ytd-import$/);
  const section = page.getByRole("region", { name: "Import year-to-date figures" });
  await expect(section.getByRole("link", { name: /Download the template/ })).toHaveAttribute("download", "year-to-date-template.csv");
  await expect(section.getByLabel("CSV file")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-ytd-import.png`, fullPage: true });
});
