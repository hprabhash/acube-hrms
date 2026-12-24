import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The tax statement (PAY-012; IMP-385; Payslips.dc.html tab "stmt"): the KPI strip, the
// computation with a section opened and the months, at one desktop and one mobile size. Layout and
// accessibility over e2e/mock-api.mjs data; behaviour is covered by the component tests and the
// API's TestTaxStatement.
const EVIDENCE = "../../.project/implementation/evidence/tax-statement";

test("my tax statement", async ({ page }, info) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/me/payroll?tab=stmt");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Income tax computation" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("navigation", { name: "My payroll" }).getByRole("link", { name: "Tax statement" })).toHaveAttribute("aria-current", "page");
  await expect(main.getByRole("region", { name: "Tax summary" })).toContainText("₹53,477");
  await main.getByRole("button", { name: /Exemptions under section 10/ }).click();
  await expect(main.getByText("House rent allowance")).toBeVisible();
  await expect(main.getByRole("region", { name: "Tax deducted each month" }).getByRole("listitem")).toHaveCount(12);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-statement.png`, fullPage: true });
});
