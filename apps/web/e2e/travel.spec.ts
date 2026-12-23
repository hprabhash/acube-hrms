import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Passport and visas (Z-41d, IMP-343) at every size: the caller's own on My profile › Bank & IDs with
// the passport dialog, and HR's Passport & visas tab with Verify and Reveal and a long name. Layout
// and accessibility over e2e/mock-api.mjs data; behaviour is covered by the component tests and the
// API's integration tests. Fictional people and numbers only.
const EVIDENCE = "../../.project/implementation/evidence/travel";
const ID = "0190a0a0-0000-7000-8000-000000000802";

test("my passport and visas", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile/bank");
  const passport = page.getByRole("region", { name: "Passport" });
  await expect(passport.getByText("••••9173")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Visas" }).getByText("Renew soon", { exact: true })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-mine.png`, fullPage: true });
  await passport.getByRole("button", { name: "Change passport" }).click();
  await expect(page.getByRole("dialog", { name: "Passport details" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-passport-dialog.png`, fullPage: true });
});

test("HR's Passport & visas tab", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto(`/hr/employees/${ID}`);
  await page.getByRole("tab", { name: "Passport & visas" }).click({ timeout: 15_000 });
  const passport = page.getByRole("region", { name: "Passport" });
  await expect(passport.getByRole("button", { name: "Verify passport" })).toBeVisible({ timeout: 15_000 });
  await expect(passport.getByRole("button", { name: "Reveal number" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr.png`, fullPage: true });
});
