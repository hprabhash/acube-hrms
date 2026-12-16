import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Payroll › Settings › Reimbursements (IMP-167) at every size and theme: the owner's defaults (a bill
// upload above Rs 500, the manager first, tax-free benefits off) with their source, then benefits
// switched on in the form, and the refusal for people without access. Layout and accessibility over
// e2e/mock-api.mjs data; behaviour is covered by the component tests and the API's integration tests.
const EVIDENCE = "../../.project/implementation/evidence/claim-settings";

test("Payroll › Settings › Reimbursements", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/settings/reimbursements");
  const main = page.getByRole("main");
  await expect(main.getByText(/Source: Owner decision 2026-12-16 \(item 13\)/)).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel("Upload a bill above (₹)")).toHaveValue("500");
  await expect(main.getByLabel(/Every claim goes to the manager first/)).toBeChecked();
  await expect(main.getByLabel(/Allow tax-free benefit claims/)).not.toBeChecked();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
  await main.getByLabel(/Allow tax-free benefit claims/).check();
  await expect(main.getByRole("button", { name: "Undo changes" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings-benefits-on.png`, fullPage: true });
});

test("Reimbursement settings refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/payroll/settings/reimbursements");
  await expect(page.getByRole("main")).toContainText("You don't have access to reimbursement settings");
});
