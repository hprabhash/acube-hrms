import { expect, test, type Browser, type Page } from "@playwright/test";

// Attendance against the real API (06-01, 06-02, 05-01; ATT): an employee checks in and out
// on the web and asks for a correction of an earlier day; with no reporting manager who can
// approve, it reaches the administrator, who approves it in Approvals and sees it in HR's
// corrections; the employee sees the decision. Each browser project works in its own
// company (apitest.SeedBrowser). Synthetic data only; reasons carry the run.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop") ? { admin: "orgadmin@tenant-a.example", person: "ATS-000001", name: "Asha A" } : { admin: "orgadmin@tenant-b.example", person: "bala@tenant-b.example", name: "Bala B" };

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
}

// Sign out, so the employee's session list is as the security journeys expect.
async function signOut(page: Page, name: string) {
  // The account menu is on the avatar in the top bar (IMP-075).
  await page.getByRole("button", { name: new RegExp("^Account menu: " + name) }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
}

async function as(browser: Browser, identifier: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, identifier);
  return page;
}

const minus = (d: string, days: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - days);
  return t.toISOString().slice(0, 10);
};

test("an employee checks in and out, and a correction is approved", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const c = company(info.project.name);
  const run = `${info.project.name.startsWith("desktop") ? "D" : "M"}${Date.now() % 100000}`;

  // Check in, then out (after an earlier run, the day may start checked in).
  const emp = await as(browser, c.person);
  await emp.goto("/attendance");
  const main = emp.getByRole("main");
  const today = main.getByRole("region", { name: "Today" });
  await expect(today.getByRole("button", { name: /^Check (in|out)$/ })).toBeVisible({ timeout: 15_000 });
  if (await today.getByRole("button", { name: "Check out" }).isVisible()) {
    await today.getByRole("button", { name: "Check out" }).click();
    // Outcomes are toasts (D-68), outside the page's main region; the newest is first.
    await expect(emp.getByRole("status").filter({ hasText: "Checked out at" }).first()).toBeVisible();
  }
  await today.getByRole("button", { name: "Check in" }).click();
  await expect(emp.getByRole("status").filter({ hasText: "Checked in at" }).first()).toBeVisible();
  await today.getByRole("button", { name: "Check out" }).click();
  await expect(emp.getByRole("status").filter({ hasText: "Checked out at" }).first()).toBeVisible();
  await expect(today).toContainText("Checked out at");

  // Ask for a correction of an earlier day; a backwards time is refused before sending.
  await main.getByRole("region", { name: "My corrections" }).getByRole("button", { name: "Request correction" }).click();
  const dialog = emp.getByRole("dialog", { name: "Request correction" });
  const max = (await dialog.getByLabel("Day", { exact: true }).getAttribute("max")) ?? "";
  const day = minus(max, 2 + (Date.now() % 40));
  await dialog.getByLabel("Day", { exact: true }).fill(day);
  await dialog.getByLabel("Correct check-in", { exact: true }).fill("09:15");
  await dialog.getByLabel("Correct check-out", { exact: true }).fill("08:00");
  // The segmented control's radios are visually hidden inside their labels: click the label, as a person does.
  await dialog.getByRole("radiogroup", { name: "What needs fixing?" }).getByText("Missed check-in", { exact: true }).click();
  await expect(dialog.getByRole("radio", { name: "Missed check-in" })).toBeChecked();
  await dialog.getByLabel("Reason").fill(`Client visit ${run}`);
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(dialog).toContainText("Check-out comes after check-in.");
  await dialog.getByLabel("Correct check-out", { exact: true }).fill("18:15");
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(emp.getByRole("status").filter({ hasText: "is waiting for approval" }).first()).toBeVisible();
  await expect(main.getByRole("table", { name: "My corrections" }).getByRole("row", { name: new RegExp(`Client visit ${run}`) })).toContainText("Pending");

  // The administrator approves it in Approvals, and sees it in HR's corrections.
  const admin = await as(browser, c.admin);
  await admin.goto("/team/approvals");
  await admin.getByRole("button", { name: /^Attendance corrections/ }).click({ timeout: 15_000 });
  const item = admin.getByRole("list", { name: "Waiting for your decision" }).getByRole("listitem").filter({ hasText: `Client visit ${run}` });
  await expect(item).toContainText("09:15 – 18:15");
  await item.getByRole("button", { name: new RegExp(`^Approve ${c.name}'s correction for`) }).click();
  await expect(admin.getByRole("status").filter({ hasText: `Approved ${c.name}'s correction` }).first()).toBeVisible();
  await admin.goto("/hr/attendance");
  await admin.getByRole("main").getByRole("button", { name: "Approved" }).click({ timeout: 15_000 });
  await expect(admin.getByRole("table", { name: "Corrections" })).toContainText(`Client visit ${run}`);

  // The employee sees the decision.
  await emp.reload();
  await expect(main.getByRole("table", { name: "My corrections" }).getByRole("row", { name: new RegExp(`Client visit ${run}`) })).toContainText("Approved", { timeout: 15_000 });
  await signOut(emp, c.name);
});
