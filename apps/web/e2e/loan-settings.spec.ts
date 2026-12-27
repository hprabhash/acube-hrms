import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Payroll › Settings › Loans and advances (IMP-165) at every size and theme: the owner's defaults
// (advances only, personal loans off with their values kept) with their source, then personal loans
// switched on in the form, and the refusal for people without access. Layout and accessibility over
// e2e/mock-api.mjs data; behaviour is covered by the component tests and the API's integration tests.
const EVIDENCE = "../../.project/implementation/evidence/loan-settings";

test("Payroll › Settings › Loans and advances", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/settings/loans");
  const main = page.getByRole("main");
  await expect(main.getByText(/Source: Owner decisions 2026-12-16 \(item 12\) and D-81 \(3\)/)).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel(/Offer salary advances/)).toBeChecked();
  await expect(main.getByLabel(/Offer personal loans/)).not.toBeChecked();
  await expect(main.getByLabel("Interest (% a year)")).toBeDisabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
  await main.getByLabel(/Offer personal loans/).check();
  await expect(main.getByLabel("Interest (% a year)")).toBeEnabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings-loans-on.png`, fullPage: true });
});

test("Loan settings refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/payroll/settings/loans");
  await expect(page.getByRole("main")).toContainText("You don't have access to loan settings");
});
