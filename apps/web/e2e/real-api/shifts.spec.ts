import { expect, test, type Browser, type Page } from "@playwright/test";

// Shifts and attendance policy against the real API (IMP-147; ATT-004; BR-ATT-001 provisional
// defaults): an attendance manager adds a shift on Attendance › Shifts & rules and assigns it
// from the employee's record; the employee checks in after the shift's start and the grace, and
// their calendar, the day and their profile show the shift and the late mark, recorded only.
// That a late mark never becomes loss of pay is proven at the API (payroll
// TestLateMarksLeaveLossOfPayUnchanged); here the month says so. Each browser project works in
// its own company (apitest.SeedBrowser, seedBrowserShifts). Synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) => (project.startsWith("desktop") ? "tenant-a.example" : "tenant-b.example");

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

test("HR adds and assigns a shift; a late check-in is marked, recorded only", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const domain = company(info.project.name);
  const name = `Early ${info.project.name.startsWith("desktop") ? "D" : "M"}${Date.now() % 100000}`;

  // Sana adds a shift: 00:30 to 08:30 every day, so a check-in after 00:45 is late.
  const hr = await as(browser, `shifts@${domain}`);
  await hr.goto("/hr/attendance?tab=shifts");
  const main = hr.getByRole("main");
  await expect(main.getByRole("region", { name: "Attendance rules" })).toContainText("After a 15-minute grace · recorded only", { timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Shifts", exact: true })).toContainText("General");
  await main.getByRole("button", { name: "Add shift" }).click();
  const add = hr.getByRole("dialog", { name: "Add shift" });
  await add.getByLabel("Name", { exact: true }).fill(name);
  await add.getByLabel("Start", { exact: true }).fill("00:30");
  await add.getByLabel("End", { exact: true }).fill("08:30");
  await add.getByLabel("Break (minutes)").fill("0");
  await add.getByLabel("Week").selectOption({ label: "Every day" });
  await add.getByRole("button", { name: "Add shift" }).click();
  await expect(main.getByRole("region", { name: "Shifts", exact: true })).toContainText(name);

  // She assigns it from Ishaan's record, from today.
  await hr.goto("/hr/employees");
  await main.getByLabel("Search employees").fill("Ishaan");
  await main.getByLabel("Search employees").press("Enter");
  // The table, or the cards under 720px (UX-B-014): both are named Employees. Exact, so "View Ishaan I" is not matched.
  await main.getByLabel("Employees", { exact: true }).getByRole("link", { name: "Ishaan I", exact: true }).click();
  await hr.getByRole("tab", { name: "Attendance" }).click({ timeout: 15_000 });
  const card = main.getByRole("region", { name: "Shift", exact: true });
  await card.getByRole("button", { name: "Change shift" }).click({ timeout: 15_000 });
  const change = hr.getByRole("dialog", { name: "Change shift" });
  await change.getByLabel("Shift").selectOption({ label: `${name} (00:30–08:30)` });
  await change.getByRole("button", { name: "Change shift" }).click();
  await expect(card).toContainText(`${name} · 00:30–08:30`);
  await expect(card).toContainText("Assigned to this person");

  // Ishaan checks in; after 00:45 company time the day is late.
  const emp = await as(browser, `ishaan@${domain}`);
  await emp.goto("/attendance");
  const me = emp.getByRole("main");
  const today = me.getByRole("region", { name: "Today" });
  await today.getByRole("button", { name: "Check in" }).click({ timeout: 15_000 });
  // Outcomes are toasts (D-68), outside the page's main region; the newest is first.
  const status = emp.getByRole("status").filter({ hasText: "Checked in at" }).first();
  await expect(status).toBeVisible();
  const at = /Checked in at (\d\d):(\d\d)/.exec((await status.textContent()) ?? "");
  const minutes = at ? Number(at[1]) * 60 + Number(at[2]) : 0;
  await emp.reload();
  // The day panel is named by the date, such as "Wednesday, 16 December"; today is selected.
  const day = me.getByRole("region", { name: /^\w+day, \d{1,2} \w+$/ });
  await expect(day.getByText("Shift", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(day).toContainText(`${name} · 00:30–08:30`);
  const stats = me.getByRole("list", { name: "This month" });
  await expect(stats).toContainText("Recorded only, never leave or pay");
  if (minutes > 45) {
    await expect(me.getByRole("list", { name: /^Days of / }).getByRole("button", { name: /Late/ })).toHaveCount(1);
    await expect(day).toContainText("Late");
  } else {
    info.annotations.push({ type: "skipped-check", description: "Checked in before 00:46 company time: not late, by the rule." });
  }

  // Her profile shows the shift with the work location, on the Employment view (UX-B-021).
  await emp.goto("/me/profile/employment");
  await expect(emp.getByRole("region", { name: "Work location" })).toContainText(`${name} · 00:30–08:30`, { timeout: 15_000 });

  // Leave things as found: check out.
  await emp.goto("/attendance");
  await me.getByRole("region", { name: "Today" }).getByRole("button", { name: "Check out" }).click({ timeout: 15_000 });
  await expect(emp.getByRole("status").filter({ hasText: "Checked out at" }).first()).toBeVisible();
});
