import { expect, test, type Browser, type Page } from "@playwright/test";

// Who's away this week (LVE-006, IMP-384; Leave.dc.html "Who's away this week · Your team") against
// the real API: an employee's own pending leave shows on My leave's team card, by name and day,
// never with the leave type (the card shows who and when only). The browser seed gives the person
// no manager, so the team is the person themself; the colleague and report cases are pinned by
// lve006_team_away_integration_test.go and db test 253. Each browser project works in its own
// company (apitest.SeedBrowser). Synthetic data only; codes carry the run so reruns stay distinct.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop") ? { admin: "orgadmin@tenant-a.example", person: "ATS-000001", name: "Asha A" } : { admin: "orgadmin@tenant-b.example", person: "bala@tenant-b.example", name: "Bala B" };

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

/** The Monday of the week the card shows: this week, or the next one on a Saturday or Sunday (India time). */
function cardMonday(now = new Date()): Date {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
  const dow = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (dow === 6 ? 2 : dow === 0 ? 1 : 1 - dow));
  return d;
}

test("an employee's own leave shows on their team's week, without its type", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const c = company(info.project.name);
  const run = `${info.project.name.startsWith("desktop") ? "D" : "M"}${Date.now() % 100000}`;
  const typeName = `Away ${run}`;

  const admin = await as(browser, c.admin);
  await admin.goto("/hr/leave");
  await admin.getByRole("button", { name: "Add leave type" }).click({ timeout: 15_000 });
  const add = admin.getByRole("dialog", { name: "Add leave type" });
  await add.getByLabel("Code").fill(`W${run}`);
  await add.getByLabel("Name").fill(typeName);
  await add.getByLabel("Days a year").fill("5");
  await add.getByRole("button", { name: "Add" }).click();
  await expect(admin.getByRole("table", { name: "Leave types" })).toContainText(typeName);

  const monday = cardMonday();
  const day = monday.toISOString().slice(0, 10);
  const emp = await as(browser, c.person);
  await emp.goto("/leave");
  await emp.getByRole("button", { name: "Apply leave" }).click({ timeout: 15_000 });
  const apply = emp.getByRole("dialog", { name: "Apply leave" });
  await apply.getByLabel("Leave type", { exact: true }).selectOption({ label: typeName });
  await apply.getByLabel("From").fill(day);
  await apply.getByLabel("To").fill(day);
  await expect(apply.getByText("1 day", { exact: true })).toBeVisible({ timeout: 15_000 });
  await apply.getByLabel("Reason (optional)").fill(`Team week ${run}`);
  await apply.getByRole("button", { name: "Submit request" }).click();
  // Outcomes are toasts (D-68), outside the page's main region; the newest is first.
  await expect(emp.getByRole("status", { name: "Leave requested" }).first()).toContainText("is waiting for approval");

  await emp.reload();
  const card = emp.getByRole("region", { name: /Who.s away/ });
  await expect(card.getByRole("list", { name: "Away" })).toContainText(c.name, { timeout: 15_000 });
  const label = `Mon ${monday.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][monday.getUTCMonth()]}`;
  // A pending request is listed as waiting; a day counts only approved absences.
  await expect(card.getByRole("list", { name: "Away" })).toContainText("waiting for approval");
  await expect(card.getByLabel(`${label}: nobody away`, { exact: true })).toBeVisible();
  // Who and when only: never the leave type or the reason.
  await expect(card).not.toContainText(typeName);
  await expect(card).not.toContainText(`Team week ${run}`);
});
