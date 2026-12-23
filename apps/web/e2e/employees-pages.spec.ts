import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Employee pages at every size and theme (03-02, 01-02): layout and accessibility over
// e2e/mock-api.mjs data with worst-case names. Behaviour runs against the real API in
// e2e/real-api/employees.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s6a";
const LONG = "Meenakshi Sundaram Ramachandran Venkataraghavan";
const ID = "0190a0a0-0000-7000-8000-000000000802";

test("the employee directory", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/employees");
  await expect(page.getByRole("main").getByRole("table", { name: "Employees" })).toContainText("சுப்பிரமணியம்", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-directory.png`, fullPage: true });
});

test("the add-employee dialog fits", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/employees");
  await page.getByRole("main").getByRole("button", { name: "Add employee" }).click({ timeout: 15_000 });
  await expect(page.getByRole("dialog", { name: "Add employee" }).getByLabel("Branch")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-add-employee.png` });
});

test("a profile and its position history", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto(`/hr/employees/${ID}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2, name: LONG })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-profile.png`, fullPage: true });
  await main.getByRole("tab", { name: "Employment" }).click();
  await expect(main.getByRole("table", { name: "Position history" })).toContainText("Scheduled");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-positions.png`, fullPage: true });
});

test("bank accounts and the add dialog", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto(`/hr/employees/${ID}`);
  const main = page.getByRole("main");
  await main.getByRole("tab", { name: "Bank & IDs" }).click({ timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Bank accounts" })).toContainText("6789");
  await expect(main.getByRole("region", { name: "Statutory IDs" })).toContainText("•••••3412K");
  // IMP-179: the UAN beside the PAN.
  await expect(main.getByRole("region", { name: "Statutory IDs" })).toContainText("100100100101");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-bank-accounts.png`, fullPage: true });
  await main.getByRole("button", { name: "Add bank account" }).click();
  await expect(page.getByRole("dialog", { name: "Add bank account" }).getByLabel("IFSC")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-add-bank-account.png` });
  await page.keyboard.press("Escape");
  // IMP-220 (KL-83): a closed account with its reason, and the close dialog.
  await expect(main.getByRole("table", { name: "Bank accounts" }).getByRole("row", { name: /1111/ })).toContainText("Closed");
  await main.getByRole("button", { name: "Close account ending 0042" }).click();
  await expect(page.getByRole("dialog", { name: "Close account ending 0042?" }).getByLabel("Reason")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-close-bank-account.png` });
});

test("my profile: overview and bank accounts", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2, name: LONG })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-profile.png`, fullPage: true });
  await main.getByRole("navigation", { name: "Profile sections" }).getByRole("link", { name: "Bank & IDs" }).click();
  await expect(main.getByRole("table", { name: "My bank accounts" })).toContainText("6789", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-bank-accounts.png`, fullPage: true });
});

test("documents: HR's tab with review actions, and my documents with the upload dialog (IMP-120)", async ({ page }, info) => {
  test.setTimeout(60_000);
  const DOCS = "../../.project/implementation/evidence/documents";
  await signInAs(page, "e2e-admin");
  await page.goto(`/hr/employees/${ID}`);
  const main = page.getByRole("main");
  await main.getByRole("tab", { name: "Documents" }).click({ timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Documents" })).toContainText("Pending review", { timeout: 15_000 });
  await expect(main.getByRole("button", { name: "Verify Address proof" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${DOCS}/${info.project.name}-hr.png`, fullPage: true });

  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile/documents");
  await expect(main.getByRole("table", { name: "Documents" })).toContainText("university seal", { timeout: 15_000 });
  await expect(main.getByRole("button", { name: /^Verify/ })).toHaveCount(0);
  await expectClean(page);
  await page.screenshot({ path: `${DOCS}/${info.project.name}-mine.png`, fullPage: true });
  await main.getByRole("button", { name: "Upload document" }).click();
  const dialog = page.getByRole("dialog", { name: "Upload a document" });
  await dialog.getByRole("button", { name: "Upload" }).click();
  await expect(dialog.getByText("Choose a file to upload.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${DOCS}/${info.project.name}-upload.png` });
});

test("without the permission, the page says so", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/employees");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("You don't have access to the employee directory");
  await expectClean(page);
});

// Z-43a (IMP-351; D-37): the employee import page, linked from Employees, fits at each size.
test("the employee import page", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/employees");
  await page.getByRole("main").getByRole("link", { name: "Import employees" }).click();
  await expect(page).toHaveURL(/\/hr\/employees\/import$/);
  const section = page.getByRole("region", { name: "Import employees" });
  await expect(section.getByRole("link", { name: /Download the template/ })).toBeVisible();
  await expect(section.getByLabel("CSV file")).toBeVisible();
  // Z-43b (IMP-353): a bank manager also has the bank account import here.
  const banks = page.getByRole("region", { name: "Import bank accounts" });
  await expect(banks.getByRole("link", { name: /Download the template/ })).toHaveAttribute("download", "bank-account-import-template.csv");
  await expect(banks.getByLabel("CSV file")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-employee-import.png`, fullPage: true });
});
