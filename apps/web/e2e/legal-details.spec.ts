import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The company's legal details (IMP-175) at every size and theme: Admin › Settings › Organisation with
// the groups, the version and source, a format refused on its field; the payslip's employer details
// with "Not set" for what is not entered; and the refusal for people without access. Layout and
// accessibility over e2e/mock-api.mjs data; behaviour is covered by the component tests and the API's
// integration tests. Fictional values only.
const EVIDENCE = "../../.project/implementation/evidence/legal-details";

test("Admin › Settings › Organisation: the legal details", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/settings/organisation");
  const main = page.getByRole("main");
  await expect(main.getByText(/Source: Owner decision 2026-12-16 \(item 28\)/)).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel("Registered name")).toHaveValue("Fictional Example Technologies Private Limited");
  await expect(main.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Organisation" })).toHaveAttribute("aria-current", "page");
  // Z-41a (D-32): the employee ID prefix, locked once there are employees, and the next code.
  const ids = main.getByRole("region", { name: "Employee IDs" });
  await expect(ids.getByText("ATS-000692")).toBeVisible();
  await expect(ids.getByText(/Locked once the company has an employee/)).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
  await main.getByLabel("TAN").fill("BLR123456B");
  await main.getByRole("button", { name: "Save legal details" }).click();
  await expect(main.getByText("Enter the TAN as 10 characters, like BLRA12345B.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-refused.png`, fullPage: true });
});

test("a payslip prints the employer details, Not set where empty", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/payroll/0190a0a0-0000-7000-8000-000000001740");
  const slip = page.getByRole("region", { name: "Employer details" });
  await expect(slip.getByText("Fictional Example Technologies Private Limited")).toBeVisible({ timeout: 15_000 });
  await expect(slip.getByText("Not set").first()).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-payslip.png`, fullPage: true });
});

test("the legal details refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/admin/settings/organisation");
  await expect(page.getByRole("main")).toContainText("You don't have access to the legal details");
});
