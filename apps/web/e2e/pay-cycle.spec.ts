import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The pay cycle and the salary structure template (IMP-163) at every size and theme: Payroll ›
// Settings with the pay date rule, the inputs cutoff and the template; a structure from the
// template; and a run's inputs after the cutoff. Layout and accessibility over e2e/mock-api.mjs
// data; behaviour is covered by the component tests and the real-API journey
// (e2e/real-api/pay-cycle.spec.ts).
const EVIDENCE = "../../.project/implementation/evidence/pay-cycle";
const RUN = "0190a0a0-0000-7000-8000-000000001701";

test("Payroll › Settings: the pay cycle and the template", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/settings");
  const main = page.getByRole("main");
  await expect(main.getByText(/last working day of the month, by the company's working week/i)).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel("Inputs cutoff")).toHaveValue("25");
  await expect(main.getByText("Basic 50% of monthly gross; HRA 50% of Basic (metro rate); Special allowance the balance.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
  await main.getByLabel("Basic (% of monthly gross)").fill("80");
  await main.getByRole("button", { name: "Save settings" }).click();
  await expect(main.getByText(/Special allowance would be negative/).first()).toBeVisible();
  await expectClean(page);
});

test("a structure from the template", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/salary");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "From the template" }).click({ timeout: 15_000 });
  const dialog = page.getByRole("dialog", { name: "A structure from the template" });
  await expect(dialog.getByLabel("Monthly gross to show (₹, optional)")).toBeVisible();
  await dialog.getByRole("button", { name: "Add structure" }).click();
  await expect(dialog.getByText("Give the structure a name.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-template.png` });
});

test("a run's inputs after the cutoff", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto(`/payroll/runs/${RUN}`);
  const main = page.getByRole("main");
  const late = main.getByRole("list", { name: "Inputs after the cutoff" });
  await expect(late).toContainText("Salary revision · From 1 Nov 2026", { timeout: 15_000 });
  await expect(main.getByText(/were due by 25 Nov 2026/)).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-run.png`, fullPage: true });
});
