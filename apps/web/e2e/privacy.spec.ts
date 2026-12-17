import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Data retention and erasure (IMP-186) at every size and theme: Settings › Data retention with every
// category off by default, the statutory records kept and the fixed Aadhaar rule; HR › Data erasure
// with a pending request, the new-request dialog with its preview and the approval dialog; and the
// refusal for people without access. Layout and accessibility over e2e/mock-api.mjs data; behaviour is
// covered by the component tests and the API's integration tests. Fictional data only.
const EVIDENCE = "../../.project/implementation/evidence/privacy";

test("the org admin: data retention settings", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/settings/retention");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Data retention" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText(/nothing here claims compliance/)).toBeVisible();
  await expect(main.getByRole("heading", { name: "Statutory records: no erase option" })).toBeVisible();
  await expect(main.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Data retention" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-retention.png`, fullPage: true });
});

test("HR: erasure requests, the preview and the approval", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-hr");
  await page.goto("/hr/erasure");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Data erasure" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("Waiting for approval")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-erasure.png`, fullPage: true });

  await main.getByRole("button", { name: "New erasure request" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Former employee").selectOption({ index: 1 });
  await expect(dialog.getByText("Payroll and wage records")).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-erasure-new.png`, fullPage: true });
  await page.keyboard.press("Escape");

  await main.getByRole("button", { name: "Approve and erase" }).first().click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Erase now" })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-erasure-approve.png`, fullPage: true });
});

test("an employee is refused both pages", async ({ page }) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/erasure");
  await expect(page.getByRole("main").getByRole("heading", { name: "You don't have access to data erasure" })).toBeVisible({ timeout: 15_000 });
  await page.goto("/admin/settings/retention");
  await expect(page.getByRole("main").getByRole("heading", { name: /You don't have access to/ })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
});
