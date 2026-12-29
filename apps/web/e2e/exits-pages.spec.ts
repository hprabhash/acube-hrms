import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Exits & settlement (HR-010; IMP-126; Exits.dc.html, Profile.dc.html) at every size and theme: the
// HR page with its KPIs and every status, the longest name and a row without branch or
// designation, the card view, an exit's record sheet with each clearance state, the start drawer
// and its checks; the IT clearer's narrower view; the employee's Separation tab and the resignation
// form; and the exit settings. Layout and accessibility over e2e/mock-api.mjs data; behaviour is
// covered by the component tests and the real-API journey (e2e/real-api/exits.spec.ts).
const EVIDENCE = "../../.project/implementation/evidence/exits";
const KAVYA = "01937000-0000-7000-8000-0000000f1201";

test("HR's exits page", async ({ page }, info) => {
  test.setTimeout(120_000);
  await signInAs(page, "e2e-exits");
  await page.goto("/hr/exits");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Exits & settlement" })).toBeVisible({ timeout: 15_000 });
  const table = main.getByRole("table", { name: "Exits" });
  await expect(table.getByRole("button", { name: "Open Kavya Iyer" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Exits at a glance" })).toContainText("Exited (12 months)");
  await expect(table).toContainText("No branch or designation");
  await expect(table).toContainText("Last day today");
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").locator('a[href="/hr/exits"]')).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr.png`, fullPage: true });

  // Every status, then the card view.
  await main.getByRole("radio", { name: /^All/ }).click();
  await expect(table).toContainText("Closed");
  await main.getByRole("button", { name: "Card view" }).click();
  await expect(main.getByRole("list", { name: "Exits" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr-cards.png`, fullPage: true });
  await main.getByRole("button", { name: "Table view" }).click();

  // The sheet: cleared, flagged and pending items, HR's own to change.
  await main.getByRole("table", { name: "Exits" }).getByRole("button", { name: "Open Kavya Iyer" }).click();
  const sheet = page.getByRole("dialog", { name: "Kavya Iyer" });
  const clearance = sheet.getByRole("list", { name: "Clearance" });
  await expect(clearance).toContainText("Flagged", { timeout: 15_000 });
  await expect(sheet.getByRole("button", { name: "Mark HR cleared" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Change terms" })).toBeVisible();
  // UX-E-110 (D-78 (5)): the laptop not returned, with HR's recovery, and a withdrawn one on record.
  const devices = sheet.getByRole("region", { name: "Devices not returned" });
  await expect(devices).toContainText("Recovery ₹30,000");
  await expect(devices).toContainText("Withdrawn: Pixel 8 (PH-0007)");
  await expect(devices.getByRole("button", { name: "Withdraw the recovery for LAP-0101" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr-sheet.png` });
  await sheet.getByRole("tab", { name: "Details" }).click();
  await expect(sheet.getByRole("region", { name: "Terms" })).toContainText("Career growth");
  await expectClean(page);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  // The start drawer and its checks, submitted from the keyboard.
  await main.getByRole("button", { name: "Record separation" }).click();
  const form = page.getByRole("dialog", { name: "Initiate separation" });
  await expect(form.getByRole("radiogroup", { name: /^Separation type/ })).toBeVisible({ timeout: 15_000 });
  await form.getByLabel(/^Reason/).press("Enter");
  await expect(form.getByText("Employee is required.")).toBeVisible();
  await expect(form.getByLabel(/^Employee/)).toBeFocused();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr-form.png` });
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
});

test("an exit opened from a link", async ({ page }) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-exits");
  await page.goto(`/hr/exits?exit=${KAVYA}`);
  await expect(page.getByRole("dialog", { name: "Kavya Iyer" }).getByRole("list", { name: "Clearance" })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
});

test("the IT clearer's view", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-clearer");
  await page.goto("/hr/exits");
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "Exits" });
  await expect(table.getByRole("button", { name: "Open Kavya Iyer" })).toBeVisible({ timeout: 15_000 });
  await expect(table).not.toContainText("Rohan Das");
  await expect(main.getByRole("button", { name: "Record separation" })).toHaveCount(0);
  await table.getByRole("button", { name: "Open Manoj Kumar" }).click();
  const sheet = page.getByRole("dialog", { name: "Manoj Kumar" });
  await expect(sheet.getByRole("button", { name: "Mark IT cleared" })).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByRole("tab")).toHaveText(["Clearance", "Details"]);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-clearer-sheet.png` });
});

test("the employee's Separation tab", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile/separation");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "On notice · last working day 29 Jan 2027" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("navigation", { name: "Profile sections" }).getByRole("link", { name: "Separation" })).toHaveAttribute("aria-current", "page");
  await expect(main.getByRole("region", { name: "Exit clearance" })).toContainText("Flagged");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-employee.png`, fullPage: true });
});

test("submitting a resignation", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-joiner");
  await page.goto("/me/profile/separation");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "No separation in progress" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("list", { name: "How separation works" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-none.png`, fullPage: true });
  await main.getByRole("button", { name: "Submit resignation" }).click();
  const form = page.getByRole("dialog", { name: "Submit resignation" });
  await expect(form.getByRole("radiogroup", { name: /^Reason/ })).toBeVisible({ timeout: 15_000 });
  await form.getByRole("button", { name: "Submit resignation" }).click();
  await expect(form.getByText("Proposed last working day is required.")).toBeVisible();
  await expect(form.getByLabel(/^Proposed last working day/)).toBeFocused();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-resign-form.png` });
});

test("the exit settings", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-exits");
  await page.goto("/hr/exits/settings");
  const main = page.getByRole("main");
  await expect(main.getByRole("spinbutton", { name: "Confirmed" })).toHaveValue("60", { timeout: 15_000 });
  await expect(main).toContainText("Provisional default");
  await main.getByRole("spinbutton", { name: "On probation" }).fill("400");
  await main.getByRole("button", { name: "Save settings" }).click();
  await expect(main.getByText("Enter whole days from 0 to 365.")).toBeVisible();
  await expect(main.getByRole("spinbutton", { name: "On probation" })).toBeFocused();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
});

test("no exits page for someone without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/exits");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
});

// Z-27f (owner decision D-14 (3)): a former employee lands on their records, with a menu of their
// records and payroll alone.
test("a former employee's records", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-former");
  await page.goto("/");
  await expect(page).toHaveURL(/\/former$/, { timeout: 15_000 });
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Your records" })).toBeVisible({ timeout: 15_000 });
  await expect(main).toContainText("closes after 20 Nov 2027");
  await expect(main.getByRole("button", { name: "Settlement statement (PDF)" })).toBeVisible();
  // Z-27g (D-14 (6)): the approved statement on screen, each line explained on request.
  const mine = main.getByRole("region", { name: "Your settlement" });
  await expect(mine.getByText("Net payable")).toBeVisible({ timeout: 15_000 });
  await mine.getByRole("button", { name: "What is Gratuity?" }).click();
  await expect(mine.getByText(/Gratuity for your continuous service/)).toBeVisible();
  if (info.project.name.startsWith("desktop")) {
    const nav = page.getByRole("navigation");
    await expect(nav.locator('a[href="/former"]')).toBeVisible();
    await expect(nav.locator('a[href="/me/payroll"]')).toBeVisible();
    await expect(nav.locator('a[href="/leave"]')).toHaveCount(0);
  }
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-former.png`, fullPage: true });
});
