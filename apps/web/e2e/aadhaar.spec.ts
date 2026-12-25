import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The Aadhaar last 4 digits (IMP-171) at every size and theme: HR's view on the profile Overview
// (masked, with the consent), the caller's own on My profile › Bank & IDs with the notice and consent
// dialog, HR's notice settings, and the refusal for people without access. Layout and accessibility
// over e2e/mock-api.mjs data; behaviour is covered by the component tests and the API's integration
// tests. Synthetic data only.
const EVIDENCE = "../../.project/implementation/evidence/aadhaar";
const ID = "0190a0a0-0000-7000-8000-000000000802";

test("HR sees the last 4 digits masked on the profile", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto(`/hr/employees/${ID}`);
  // The Aadhaar card is on the Personal tab, with the personal details (UX-B-018).
  await page.getByRole("tab", { name: "Personal" }).click({ timeout: 15_000 });
  const card = page.getByRole("region", { name: "Aadhaar" });
  await expect(card.getByText("XXXX XXXX 4821")).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText("Consent recorded by HR");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr-profile.png`, fullPage: true });
});

test("my Aadhaar: the notice and consent before the last 4 digits", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile/bank");
  const card = page.getByRole("region", { name: "Aadhaar" });
  await expect(card.getByText("Not on file")).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-mine.png`, fullPage: true });
  await card.getByRole("button", { name: "Add last 4 digits" }).click();
  const dialog = page.getByRole("dialog", { name: "Add Aadhaar last 4 digits" });
  await expect(dialog.getByText("Notice (version 1)")).toBeVisible();
  await dialog.getByLabel("Last 4 digits").fill("234567891234");
  await dialog.getByRole("button", { name: "Save with consent" }).click();
  await expect(dialog.getByText("Enter only the last 4 digits, not the full Aadhaar number.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-consent-dialog.png`, fullPage: true });
});

test("HR › Employees › Aadhaar notice", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/employees/aadhaar");
  const main = page.getByRole("main");
  await expect(main.getByText(/Source: Owner decision 2026-12-16 \(F6\)/)).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel("Notice text")).toHaveValue(/Giving it is voluntary/);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-notice.png`, fullPage: true });
});

test("the Aadhaar notice refuses people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/employees/aadhaar");
  await expect(page.getByRole("main")).toContainText("You don't have access to the Aadhaar notice");
});