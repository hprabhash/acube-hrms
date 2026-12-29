import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The timesheet deadline and rules (IMP-161) at every size and theme: the employee's week with its
// deadline, late mark and a long note; a manager's team weeks with the late and overdue marks and
// the reopen form with a long reason; and Timesheets › Settings. Layout and accessibility over
// e2e/mock-api.mjs data; behaviour is covered by the component tests and the real-API journey
// (e2e/real-api/timesheet-rules.spec.ts).
const EVIDENCE = "../../.project/implementation/evidence/timesheet-rules";

test("the employee's week: deadline, late mark and a note", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/timesheets?week=2026-11-30");
  const main = page.getByRole("main");
  await expect(main.getByText("Due Mon 7 Dec, 12:00")).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("Submitted late")).toBeVisible();
  // Choose Wednesday, the noted day: from 900px the day strip links to it; below that the day tabs
  // show one day's entries at a time (UX-C-015).
  const strip = main.getByRole("list", { name: /^Days of / });
  const tabs = main.getByRole("tablist", { name: "Day" });
  await expect(strip.or(tabs)).toBeVisible();
  if (await tabs.isVisible()) await tabs.getByRole("tab", { name: /Wed 2 Dec/ }).click();
  else await strip.getByRole("link", { name: /Wed 2 Dec/ }).click();
  await expect(main.getByText(/Store cut-over night/)).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-week.png`, fullPage: true });
});

test("a manager's team weeks and the reopen form", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-manager");
  await page.goto("/team/timesheets");
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "Timesheet weeks" });
  await expect(table.getByText("Submitted late")).toBeVisible({ timeout: 15_000 });
  await expect(table.getByText("Overdue")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-team.png`, fullPage: true });
  await table.getByRole("button", { name: /^View .* week of 23 – 29 Nov 2026$/ }).click();
  const dialog = page.getByRole("dialog", { name: /timesheet, 23 – 29 Nov 2026$/ });
  await expect(dialog.getByLabel("Reason for reopening")).toBeVisible({ timeout: 15_000 });
  await expect(dialog).toContainText("Last reopened by Karthik Raman Subramanian Iyer");
  await dialog.getByLabel("Reason for reopening").fill("x");
  await dialog.getByRole("button", { name: "Reopen week" }).click();
  await expect(dialog.getByText("Give a reason of 3 to 500 characters.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reopen.png` });
});

test("Timesheets › Settings", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/timesheets/settings");
  const main = page.getByRole("main");
  await expect(main.getByText(/Source: Default set on 16 Dec 2026/)).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel("Deadline day")).toHaveValue("1");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
});

test("Timesheets › Settings refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/timesheets/settings");
  await expect(page.getByRole("main")).toContainText("You don't have access to timesheet settings");
});
