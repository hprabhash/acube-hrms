import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Attendance, corrections in the approvals inbox, HR's corrections and an employee's
// attendance at every size and theme (06-01, 06-02, 05-01): layout and accessibility over
// e2e/mock-api.mjs data with worst-case names and reasons. Behaviour runs against the real
// API in e2e/real-api/attendance.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s9";

test("my attendance", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/attendance");
  const main = page.getByRole("main");
  await expect(main.getByRole("button", { name: "Check out" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("list", { name: /^Days of / })).toBeVisible();
  await expect(main.getByRole("table", { name: "My corrections" })).toContainText("Work from home is not available");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-attendance.png`, fullPage: true });
  await main.getByRole("button", { name: "Request correction" }).last().click();
  await expect(page.getByRole("dialog", { name: "Request correction" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-correction.png` });
});

test("corrections in the approvals inbox", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/team/approvals");
  await page.getByRole("button", { name: /^Attendance corrections/ }).click({ timeout: 15_000 });
  const list = page.getByRole("list", { name: "Waiting for your decision" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list).toContainText("Biometric gate was down");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-approvals.png`, fullPage: true });
});

test("HR's corrections and an employee's attendance", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/attendance");
  await expect(page.getByRole("main").getByRole("table", { name: "Corrections" })).toContainText("Meenakshi Sundaram", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-corrections.png`, fullPage: true });
  await page.goto("/hr/employees/0190a0a0-0000-7000-8000-000000000802");
  await page.getByRole("tab", { name: "Attendance" }).click({ timeout: 15_000 });
  await expect(page.getByRole("main").getByRole("list", { name: "This month" })).toBeVisible();
  // IMP-147: the shift with its history, and the late marks in the month.
  await expect(page.getByRole("main").getByRole("region", { name: "Shift", exact: true })).toContainText("General · 09:00–18:00");
  await expect(page.getByRole("main").getByRole("list", { name: "This month" })).toContainText("Late marks");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-employee.png`, fullPage: true });
});

test("shifts and rules (IMP-147)", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/attendance?tab=shifts");
  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: "Shifts", exact: true })).toContainText("US support for the North American enterprise customers", { timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Attendance rules" })).toContainText("After a 15-minute grace · recorded only");
  await expect(main.getByRole("table", { name: /State limits/ })).toContainText("Karnataka");
  await expect(main.getByRole("region", { name: "Night-work safeguards" })).toContainText("Not complete");
  await expect(main.getByRole("region", { name: "Branch shifts" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-shifts.png`, fullPage: true });
  await main.getByRole("button", { name: "Add shift" }).click();
  await expect(page.getByRole("dialog", { name: "Add shift" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-shift-form.png` });
});

test("my attendance shows late days", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/attendance");
  await expect(page.getByRole("main").getByRole("button", { name: /10 December.*Late/ })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
});

test("attendance corrections refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/attendance");
  await expect(page.getByRole("main")).toContainText("You don't have access to attendance");
});
