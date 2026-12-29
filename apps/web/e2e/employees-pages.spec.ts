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
  // The table, or the cards under 720px (UX-B-014): both are named Employees.
  const main = page.getByRole("main");
  await expect(main.getByLabel("Employees", { exact: true })).toContainText("சுப்பிரமணியம்", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-directory.png`, fullPage: true });
});

// UX-B-014: the view switch. A phone opens on the cards; either view is one click away.
test("the directory's card view and its switch", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/employees");
  const main = page.getByRole("main");
  const phone = (page.viewportSize()?.width ?? 0) < 720;
  await expect(main.getByRole("button", { name: phone ? "Card view" : "Table view" })).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
  await main.getByRole("button", { name: "Card view" }).click();
  const cards = main.getByRole("list", { name: "Employees" });
  await expect(cards.getByRole("article").first()).toContainText("Reports to", { timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Employees" })).toHaveCount(0);
  // The cards never widen the page.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-directory-cards.png`, fullPage: true });
  await main.getByRole("button", { name: "Table view" }).click();
  await expect(main.getByRole("table", { name: "Employees" })).toBeVisible();
});

// UX-B-013: the bulk bar over the selected rows, and an action's dialog, at every size.
test("the directory's bulk bar", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/employees");
  const main = page.getByRole("main");
  if ((page.viewportSize()?.width ?? 0) < 720) await main.getByRole("button", { name: "Table view" }).click({ timeout: 15_000 });
  const table = main.getByRole("table", { name: "Employees" });
  const boxes = table.getByRole("checkbox", { name: /^Select (?!all)/ });
  await boxes.nth(0).check({ timeout: 15_000 });
  await boxes.nth(1).check();
  const bar = page.getByRole("toolbar", { name: "Bulk actions for 2 people" });
  await expect(bar).toBeVisible();
  // The bar floats inside the screen and never widens the page.
  const box = await bar.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= (page.viewportSize()?.width ?? 0) + 1).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-directory-bulk.png` });
  await bar.getByRole("button", { name: "Move branch" }).click();
  const dialog = page.getByRole("dialog", { name: "Move 2 people to a branch" });
  await expect(dialog.getByLabel("Branch")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-directory-bulk-move.png` });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await bar.getByRole("button", { name: "Clear selection" }).click();
  await expect(page.getByRole("toolbar", { name: /^Bulk actions/ })).toHaveCount(0);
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
  // The name is the page's h1, in the hero (UX-B-016).
  await expect(main.getByRole("heading", { level: 1, name: LONG })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "About" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-profile.png`, fullPage: true });
  // UX-B-018: the personal and contact lists are on Personal.
  await main.getByRole("tab", { name: "Personal" }).click();
  await expect(main.getByRole("region", { name: "Personal details" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-profile-personal.png`, fullPage: true });
  await main.getByRole("tab", { name: "Employment" }).click();
  await expect(main.getByRole("region", { name: "Role" })).toBeVisible();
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
  // The name is the page's h1, in the hero with the tabs (UX-B-020).
  await expect(main.getByRole("heading", { level: 1, name: LONG })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "About" })).toBeVisible({ timeout: 15_000 });
  // IMP-423: the Online dot is on the photo, and on a desktop every section's tab is in the card.
  const dot = main.getByRole("img", { name: "Online" });
  if (await dot.count()) {
    const inside = await dot.evaluate((el) => {
      const d = el.getBoundingClientRect();
      const a = el.previousElementSibling!.getBoundingClientRect();
      return d.left >= a.left && d.right <= a.right + 2 && d.bottom <= a.bottom + 2;
    });
    expect(inside, "the Online dot is off the photo").toBe(true);
  }
  const sections = main.getByRole("navigation", { name: "Profile sections" });
  // IMP-424: the card with its tabs is compact. It is 189px for ordinary details; this person's long
  // email and cleared verification each add a line (245px). The card before it was about 325px at least.
  const card = (await main.locator("section").filter({ has: page.getByRole("heading", { level: 1 }) }).boundingBox())!;
  if (info.project.name.startsWith("desktop")) expect(card.height).toBeLessThanOrEqual(250);
  if (info.project.name.startsWith("desktop")) expect(await sections.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-profile.png`, fullPage: true });
  // UX-B-021: the Employment view.
  await main.getByRole("navigation", { name: "Profile sections" }).getByRole("link", { name: "Employment" }).click();
  await expect(main.getByRole("region", { name: "Work location" })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-employment.png`, fullPage: true });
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
  // UX-B-013: what HR asked for from the directory.
  await expect(main.getByRole("region", { name: "HR asked you to upload" })).toContainText("Address proof");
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
