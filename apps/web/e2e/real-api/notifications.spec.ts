import { expect, test, type Browser, type Page } from "@playwright/test";

// Notifications against the real API (IMP-135, IMP-136; NOTIF-001): an employee applies for leave,
// the administrator approves it, the employee's bell count rises, and the notification opens the
// leave and is marked read. Each browser project works in its own company (apitest.SeedBrowser:
// the administrator decides, as in leave.spec.ts, because the employee has no approving manager).
// Synthetic data only; the leave type carries the run so reruns stay distinct.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop") ? { admin: "orgadmin@tenant-a.example", person: "ATS-000001", name: "Asha A" } : { admin: "orgadmin@tenant-b.example", person: "bala@tenant-b.example", name: "Bala B" };

async function as(browser: Browser, identifier: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

/** The bell's unread count, from its name ("Notifications, 3 unread" or "Notifications"). */
async function unread(page: Page): Promise<number> {
  const name = (await page.getByRole("link", { name: /^Notifications(, \d+ unread)?$/ }).first().getAttribute("aria-label")) ?? "";
  return Number(/(\d+) unread/.exec(name)?.[1] ?? 0);
}

/** A weekday in March 2027 picked by the run, so reruns rarely ask for the same day. */
function weekday(seed: number) {
  const d = new Date(Date.UTC(2027, 2, 1 + (seed % 28)));
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

test("an approved leave raises the requester's bell and its notification opens the leave", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const c = company(info.project.name);
  const seed = Date.now() % 100000;
  const run = `${info.project.name.startsWith("desktop") ? "D" : "M"}N${seed}`;
  const typeName = `Leave ${run}`;
  const day = weekday(seed);

  // The administrator adds a paid type with five days a year.
  const admin = await as(browser, c.admin);
  await admin.goto("/hr/leave");
  await admin.getByRole("button", { name: "Add leave type" }).click({ timeout: 15_000 });
  const add = admin.getByRole("dialog", { name: "Add leave type" });
  await add.getByLabel("Code").fill(`L${run}`.slice(0, 20));
  await add.getByLabel("Name").fill(typeName);
  await add.getByLabel("Days a year").fill("5");
  await add.getByRole("button", { name: "Add" }).click();
  await expect(admin.getByRole("table", { name: "Leave types" })).toContainText(typeName);

  // The employee applies for one day and notes the bell.
  const emp = await as(browser, c.person);
  await emp.goto("/leave");
  await emp.getByRole("button", { name: "Apply leave" }).click({ timeout: 15_000 });
  const apply = emp.getByRole("dialog", { name: "Apply leave" });
  await apply.getByLabel("Leave type", { exact: true }).selectOption({ label: typeName });
  await apply.getByLabel("From").fill(day);
  await apply.getByLabel("To").fill(day);
  await expect(apply.getByText("1 day counted")).toBeVisible({ timeout: 15_000 });
  await apply.getByLabel("Reason (optional)").fill(`Notified ${run}`);
  await apply.getByRole("button", { name: "Submit request" }).click();
  // Outcomes are toasts (D-68), outside the page's main region; the newest is first.
  await expect(emp.getByRole("status", { name: "Leave requested" }).first()).toContainText("is waiting for approval");
  await emp.goto("/");
  await expect(emp.getByRole("link", { name: /^Notifications/ }).first()).toBeVisible({ timeout: 15_000 });
  const before = await unread(emp);

  // The administrator approves it.
  await admin.goto("/team/approvals");
  // The inbox opens on the first tab with something waiting (Timesheets first, UX-C-018).
  await admin.getByRole("main").getByRole("button", { name: /^Leave/ }).click({ timeout: 15_000 });
  const inbox = admin.getByRole("list", { name: "Waiting for your decision" });
  await expect(inbox).toContainText(`Notified ${run}`, { timeout: 15_000 });
  await inbox.getByRole("button", { name: new RegExp(`^Approve ${c.name}'s ${typeName.toLowerCase()} for `) }).click();
  // The outcome is a toast (D-68), outside the page's main region.
  await expect(admin.getByRole("status", { name: "Request approved" })).toContainText("Approved");

  // The requester's bell counts it: on focus, without waiting for the minute's poll.
  await emp.reload();
  await expect.poll(() => unread(emp), { timeout: 15_000 }).toBeGreaterThan(before);
  const after = await unread(emp);

  // The notification is in Today, unread, and opens the leave.
  await emp.getByRole("link", { name: /^Notifications/ }).first().click();
  await expect(emp).toHaveURL(/\/notifications$/);
  const today = emp.getByRole("tabpanel").getByRole("list", { name: "Today" });
  const item = today.getByRole("listitem").filter({ hasText: "Your leave request was approved" }).filter({ hasText: "Unread" }).first();
  await expect(item).toBeVisible({ timeout: 15_000 });
  await item.getByRole("link", { name: "View leave" }).click();
  await expect(emp).toHaveURL(/\/leave$/);
  await expect(emp.getByRole("table", { name: "My requests" }).getByRole("row").filter({ hasText: typeName })).toContainText("Approved", { timeout: 15_000 });

  // Opening it marked it read.
  await expect.poll(() => unread(emp), { timeout: 15_000 }).toBeLessThan(after);
});
