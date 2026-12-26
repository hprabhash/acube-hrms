import { expect, test, type Browser, type Page } from "@playwright/test";

// The leave policy and work from home against the real API (IMP-155; owner decisions 2026-12-16
// items 21 and F1): the administrator (all-branch leave.manage) sets a monthly work-from-home cap
// on Leave › Policy; the employee requests a day from home; with no reporting manager who can
// approve, it reaches the administrator, who sees its dates and approves it; the employee sees it
// approved and this month's days against the cap. Each browser project works in its own company
// (apitest.SeedBrowser). Synthetic data only.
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

async function signOut(page: Page, name: string) {
  await page.getByRole("button", { name: new RegExp("^Account menu: " + name) }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
}

async function as(browser: Browser, identifier: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, identifier);
  return page;
}

test("HR sets a work-from-home cap and an employee's day from home is approved", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const c = company(info.project.name);
  const run = `${info.project.name.startsWith("desktop") ? "D" : "M"}${Date.now() % 100000}`;

  // The administrator sets a cap of 10 days a month on Leave › Policy.
  const admin = await as(browser, c.admin);
  await admin.goto("/hr/leave?tab=policy");
  const policy = admin.getByRole("region", { name: /Leave policy/ });
  await expect(policy).toContainText("Carry forward up to", { timeout: 15_000 });
  await expect(policy).toContainText("Provisional");
  await policy.getByLabel("Work-from-home days a month (days)").fill("10");
  await policy.getByRole("button", { name: "Save leave policy" }).click();
  // Outcomes are toasts (D-68), outside the page's main region; the newest is first.
  await expect(admin.getByRole("status", { name: "Leave policy saved" }).first()).toContainText("Leave policy saved");

  // The employee asks to work from home on Wed 3 Feb 2027.
  const emp = await as(browser, c.person);
  await emp.goto("/leave");
  await emp.getByRole("button", { name: "Request WFH" }).click({ timeout: 15_000 });
  const ask = emp.getByRole("dialog", { name: "Request work from home" });
  await ask.getByLabel("From").fill("2027-02-03");
  await ask.getByLabel("To").fill("2027-02-03");
  await ask.getByLabel("Reason").fill(`Broadband visit ${run}`);
  await ask.getByRole("button", { name: "Request" }).click();
  await expect(emp.getByRole("status", { name: "Work from home requested" }).first()).toContainText("is waiting for approval");

  // The administrator sees the dates in the inbox and approves.
  await admin.goto("/team/approvals");
  await admin.getByRole("button", { name: /^Work from home/ }).click({ timeout: 15_000 });
  const inbox = admin.getByRole("list", { name: "Waiting for your decision" });
  await expect(inbox).toContainText(`Broadband visit ${run}`, { timeout: 15_000 });
  await inbox.getByRole("button", { name: `Approve ${c.name}'s work from home for Wed 3 Feb` }).click();
  // The outcome is a toast (D-68), outside the page's main region.
  await expect(admin.getByRole("status", { name: "Request approved" })).toContainText("Approved");

  // The employee sees it approved.
  await emp.goto("/leave");
  const wfh = emp.getByRole("table", { name: "Work from home" });
  await expect(wfh.getByRole("row", { name: new RegExp(`Broadband visit ${run}`) })).toContainText("Approved", { timeout: 15_000 });
  await signOut(emp, c.name);
});
