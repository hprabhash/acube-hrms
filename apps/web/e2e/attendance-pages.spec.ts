import { expect, test } from "@playwright/test";
import { expectClean, expectInView, signInAs } from "./checks";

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
  // IMP-420: a phone shows the whole week and each correction's status without scrolling sideways.
  await expectInView(page, main.getByRole("list", { name: /^Days of / }).getByRole("listitem"));
  await expectInView(page, main.getByRole("table", { name: "My corrections" }).getByRole("cell"));
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-attendance.png`, fullPage: true });
  // Z-32b (D-22b (7)): a night shift's correction shows its next-day check-out.
  await expect(main.getByRole("table", { name: "My corrections" })).toContainText("22:00 – 06:00 next day");
  await main.getByRole("button", { name: "Request correction" }).last().click();
  await expect(page.getByRole("dialog", { name: "Request correction" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Request correction" }).getByLabel("Check-out is the next day (night shift)")).not.toBeChecked();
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
  // Z-32h (D-22b (6)): the rotating roster.
  await expect(page.getByRole("main").getByRole("table", { name: "Roster from 2 Nov 2026" })).toContainText("Rest");
  // Z-32g2 (D-22b (5)): overtime eligibility, with the consent date.
  await expect(page.getByRole("main").getByRole("region", { name: "Shift", exact: true })).toContainText("Overtime pay: eligible since 1 Dec 2026, consent given 28 Nov 2026");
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
  // Z-32g3 (D-22b (5)): the overtime pay rate, provisional defaults.
  await expect(main.getByRole("region", { name: "Attendance rules" })).toContainText("paid at 200% of the hourly rate: the month's wages ÷ 26 days ÷ 8 h");
  await expect(main.getByRole("table", { name: /State limits/ })).toContainText("Karnataka");
  await expect(main.getByRole("region", { name: "Night-work safeguards" })).toContainText("Not complete");
  await expect(main.getByRole("region", { name: "Branch shifts" })).toBeVisible();
  // Z-33a (D-22): the branch geofences, off by default.
  await expect(main.getByRole("table", { name: "Branch geofences" })).toContainText("On · 200 m");
  // Z-33b (D-22): the biometric devices.
  await expect(main.getByRole("table", { name: "Biometric devices" })).toContainText("Online");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-shifts.png`, fullPage: true });
  await main.getByRole("button", { name: "Add shift" }).click();
  await expect(page.getByRole("dialog", { name: "Add shift" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-shift-form.png` });
});

test("flags for HR (IMP-157)", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/attendance?tab=flags");
  const table = page.getByRole("main").getByRole("table", { name: "Flags for HR" });
  await expect(table).toContainText("Meenakshi Sundaram Venkataraman Iyer", { timeout: 15_000 });
  await expect(table).toContainText("Half day · 3 h 15 m worked");
  await expect(page.getByRole("main")).toContainText("Nothing is deducted until HR confirms a flag as loss of pay");
  // Z-32f (D-22b (4)): a flag left open when November's payroll was approved is still decided.
  await expect(table.getByRole("row", { name: /Deepa Nair/ })).toContainText("Payroll approved · the next monthly run charges it");
  await expect(table.getByRole("button", { name: /^Decide on Deepa Nair/ })).toBeVisible();
  await expect(table.getByRole("button", { name: /Arun Prakash/ })).toHaveCount(0);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-flags.png`, fullPage: true });
  await table.getByRole("button", { name: /^Decide on Ravi Kumar/ }).click();
  const dialog = page.getByRole("dialog", { name: "Decide on the flag" });
  await expect(dialog.getByRole("radio", { name: "Confirm as loss of pay" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-flag-decision.png` });
  // The rules screen shows the thresholds with their source.
  await page.goto("/hr/attendance?tab=shifts");
  const rules = page.getByRole("main").getByRole("region", { name: "Attendance rules" });
  await expect(rules).toContainText("Under 4 h 30 m worked · flagged for HR", { timeout: 15_000 });
  await expect(rules).toContainText("Owner decision 2026-12-16 (items 2, 3)");
  // Z-32a (D-22b (1), (2)): early leave and the missed check-out flag days.
  await expect(rules).toContainText("Checked out over 15 minutes before the shift ends · recorded only, never leave or pay");
  await expect(rules).toContainText("flagged for HR after 3 working days");
  // The mock's attendance area is locked by an org admin (IMP-152): read-only, with who and why.
  await expect(rules.getByRole("note")).toContainText("Locked by");
  await expect(rules.getByRole("button", { name: "Change half day" })).toHaveCount(0);
  await expectClean(page);
});

// Z-32e (KL-126): the monthly reminder links to /hr/attendance/flags (a notification link carries no
// query), which opens the Flags for HR tab.
test("the flags reminder's link opens Flags for HR", async ({ page }) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/attendance/flags");
  await expect(page).toHaveURL(/\/hr\/attendance\?tab=flags$/);
  await expect(page.getByRole("main").getByRole("table", { name: "Flags for HR" })).toBeVisible({ timeout: 15_000 });
});

// Z-32g1 (D-22b (5)): the Overtime tab.
test("the overtime report", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/attendance?tab=overtime");
  const table = page.getByRole("main").getByRole("table", { name: /^Overtime, / });
  await expect(table).toContainText("Meenakshi Sundaram Venkataraman Iyer", { timeout: 15_000 });
  await expect(table).toContainText("4 h 30 m");
  await expect(table).toContainText("Approved 3 h of 4 h 30 m payable, by Meena Krishnan");
  await expect(page.getByRole("main")).toContainText("whichever is more");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-overtime.png`, fullPage: true });
});

// Z-32d (D-08): the Export tab, for attendance.export. The export itself is the API's (TestAttendanceExport).
test("the attendance export", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/attendance?tab=export");
  const card = page.getByRole("main").getByRole("region", { name: "Export attendance" });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.getByLabel("Month")).toBeVisible();
  await expect(card.getByRole("button", { name: "Export CSV" })).toBeEnabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-export.png` });
});

test("my attendance shows late days", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/attendance");
  await expect(page.getByRole("main").getByRole("button", { name: /10 December.*Late/ })).toBeVisible({ timeout: 15_000 });
  // IMP-157: a day flagged for HR is named in the calendar.
  await expect(page.getByRole("main").getByRole("button", { name: /9 December.*Absent\?/ })).toBeVisible();
  await expectClean(page);
});

test("attendance corrections refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/attendance");
  await expect(page.getByRole("main")).toContainText("You don't have access to attendance");
});
