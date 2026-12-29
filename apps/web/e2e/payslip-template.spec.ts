import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Payroll › Settings › Payslip template (UX-D-027; owner decision D-79) at every size and theme: the
// design's Templates panel with the Regular payslip, the eight switches at their defaults with the
// source, the preview following a switch, and the refusal for people without access. Layout and
// accessibility over e2e/mock-api.mjs data; behaviour is covered by the component tests and the
// API's integration tests.
const EVIDENCE = "../../.project/implementation/evidence/payslip-template";

test("Payroll › Settings › Payslip template", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/settings");
  await page.getByRole("main").getByRole("link", { name: "Payslip template" }).click();
  await expect(page).toHaveURL(/\/payroll\/settings\/payslip-template$/);
  const main = page.getByRole("main");
  await expect(main.getByText(/Source: The standard payslip template/)).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("link", { name: /Regular payslip/ })).toHaveAttribute("aria-current", "true");
  await expect(main.getByRole("switch")).toHaveCount(8);
  await expect(main.getByRole("switch", { name: "PAN" })).toHaveAttribute("aria-checked", "true");
  await expect(main.getByRole("switch", { name: "Leave balance" })).toHaveAttribute("aria-checked", "false");
  const preview = main.getByRole("article", { name: "Sample payslip" });
  await expect(preview.getByText("Net pay")).toBeVisible();
  await expect(preview.getByText("Leave balance")).toHaveCount(0);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-template.png`, fullPage: true });
  await main.getByRole("switch", { name: "Leave balance" }).click();
  await expect(preview.getByText("EL 14 · CL 4 · SL 6")).toBeVisible();
  await expect(main.getByRole("button", { name: "Save" })).toBeEnabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-template-leave-on.png`, fullPage: true });
});

test("The payslip template refuses people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/payroll/settings/payslip-template");
  await expect(page.getByRole("main")).toContainText("You don't have access to the payslip template");
});
