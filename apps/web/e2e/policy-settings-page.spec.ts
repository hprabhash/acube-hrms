import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Admin › Policy settings (IMP-152) at every size and theme: the area cards with version, dates,
// source and lock, the provisional mark on a statutory area, and the history dialog. Layout and
// accessibility over e2e/mock-api.mjs data; behaviour is covered by the component tests and the
// real-API journey (e2e/real-api/policy-settings.spec.ts).
const EVIDENCE = "../../.project/implementation/evidence/policy-settings";

test("the policy settings areas and an area's history", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/policy-settings");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Policy settings" })).toBeVisible({ timeout: 15_000 });
  const attendance = main.getByRole("article", { name: "Attendance rules and shifts" });
  await expect(attendance).toContainText("Locked by Karthik Raman", { timeout: 15_000 });
  // IMP-155: the leave policy area, with the leave year's wording and a link to Leave › Policy.
  await expect(main.getByRole("article")).toHaveCount(5);
  await expect(main.getByRole("article", { name: "Leave policy" })).toBeVisible();
  await expect(main.getByRole("article", { name: "Payroll settings and salary components" })).toContainText("Owner-approved; awaiting adviser confirmation");
  await expect(attendance.getByRole("button", { name: "Unlock" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-areas.png`, fullPage: true });

  await attendance.getByRole("button", { name: "History" }).click();
  const dialog = page.getByRole("dialog", { name: "Attendance rules and shifts: history" });
  await expect(dialog.getByRole("listitem")).toHaveCount(2, { timeout: 15_000 });
  await expect(dialog).toContainText("Grace minutes");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-history.png`, fullPage: true });
  await page.keyboard.press("Escape");

  // Z-52a (KL-121): the changes dated ahead, one blocked by the lock; none for an area that takes none.
  await expect(main.getByRole("article", { name: "Project dashboard and planner" }).getByRole("button", { name: "Dated ahead" })).toHaveCount(0);
  await attendance.getByRole("button", { name: "Dated ahead" }).click();
  const ahead = page.getByRole("dialog", { name: "Attendance rules and shifts: dated ahead" });
  await expect(ahead.getByRole("listitem")).toHaveCount(2, { timeout: 15_000 });
  await expect(ahead).toContainText("Not applied");
  await expect(ahead.getByRole("button", { name: "Cancel change from 1 Jan 2027" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-dated-ahead.png`, fullPage: true });
});

test("policy settings refuse people with no settings area", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/admin/policy-settings");
  await expect(page.getByRole("main")).toContainText("You don't have access to policy settings");
});