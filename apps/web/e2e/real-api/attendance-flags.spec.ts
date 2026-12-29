import { expect, test, type Browser, type Page } from "@playwright/test";

// Flags for HR against the real API (IMP-157; owner decision 2026-12-16 items 2 and 3; BR-ATT-001
// provisional defaults): Farah F works a seven-day shift and never checks in (apitest
// seedBrowserShifts), so her past days are "Absent?" flags. Sana (attendance.manage, all branches)
// opens Attendance › Flags for HR, confirms the latest open one as loss of pay with a reason, and
// finds it under Loss of pay. That a confirmation feeds payroll as loss of pay, and a dismissal does
// not, is proven at the API (payroll TestConfirmedFlagsAreLossOfPay). Each browser project works in
// its own company. Synthetic data only.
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

test("HR confirms an Absent? flag as loss of pay, with a reason", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const run = `${info.project.name.startsWith("desktop") ? "D" : "M"}${Date.now() % 100000}`;
  const hr = await as(browser, `shifts@${company(info.project.name)}`);
  await hr.goto("/hr/attendance?tab=flags");
  const main = hr.getByRole("main");
  const table = main.getByRole("table", { name: "Flags for HR" });
  await expect(table).toContainText("Farah F", { timeout: 30_000 });
  await expect(main).toContainText("Nothing is deducted until HR confirms a flag as loss of pay");

  // The latest open flag of Farah's.
  const decide = table.getByRole("button", { name: /^Decide on Farah F, / }).first();
  const label = (await decide.getAttribute("aria-label")) ?? "";
  const day = label.replace("Decide on Farah F, ", "");
  await decide.click();
  const dialog = hr.getByRole("dialog", { name: "Decide on the flag" });
  await expect(dialog).toContainText("Absent? · no check-in and no leave");
  await dialog.getByRole("radio", { name: "Confirm as loss of pay" }).check();
  await dialog.getByLabel("Reason").fill(`No word from Farah ${run}`);
  await dialog.getByRole("button", { name: "Save decision" }).click();
  // Outcomes are toasts (D-68), outside the page's main region; the newest is first.
  await expect(hr.getByRole("status", { name: "Loss of pay confirmed" }).first()).toContainText(`Farah F, ${day}: confirmed as loss of pay`);

  // Under Loss of pay, with who decided and why.
  await main.getByRole("button", { name: "Loss of pay", exact: true }).click();
  await expect(table.getByRole("row", { name: new RegExp(`Farah F.*${day}.*by Sana Shifts.*No word from Farah ${run}`) })).toBeVisible({ timeout: 15_000 });
});
