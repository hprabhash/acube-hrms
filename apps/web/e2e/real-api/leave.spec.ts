import { expect, test, type Browser, type Page } from "@playwright/test";

// Leave and approvals against the real API (07-01, 05-01, 06-03; LVE, APR): an administrator
// with all-branch leave.manage adds a leave type; an employee applies with a live day count;
// with no reporting manager who can approve, the request reaches the administrator, who
// rejects one request with a reason and approves the other; the employee sees both decisions
// and the balance after. Each browser project works in its own company (apitest.SeedBrowser).
// Synthetic data only; codes carry the run so reruns stay distinct.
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

test("an employee applies for leave and the administrator decides", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const c = company(info.project.name);
  const run = `${info.project.name.startsWith("desktop") ? "D" : "M"}${Date.now() % 100000}`;
  const typeName = `Leave ${run}`;

  // The administrator adds a paid type with five days a year.
  const admin = await as(browser, c.admin);
  await admin.goto("/hr/leave");
  await admin.getByRole("button", { name: "Add leave type" }).click({ timeout: 15_000 });
  const add = admin.getByRole("dialog", { name: "Add leave type" });
  await add.getByLabel("Code").fill(`L${run}`);
  await add.getByLabel("Name").fill(typeName);
  await add.getByLabel("Days a year").fill("5");
  await add.getByRole("button", { name: "Add" }).click();
  await expect(admin.getByRole("table", { name: "Leave types" })).toContainText(typeName);

  // The employee applies: Mon 4 to Wed 6 Jan 2027 is three working days.
  const emp = await as(browser, c.person);
  await emp.goto("/leave");
  await emp.getByRole("button", { name: "Apply leave" }).click({ timeout: 15_000 });
  let apply = emp.getByRole("dialog", { name: "Apply leave" });
  await apply.getByLabel("Leave type", { exact: true }).selectOption({ label: typeName });
  await apply.getByLabel("From").fill("2027-01-04");
  await apply.getByLabel("To").fill("2027-01-06");
  await expect(apply.getByText("3 days", { exact: true })).toBeVisible({ timeout: 15_000 });
  await apply.getByLabel("Reason (optional)").fill(`Trip ${run}`);
  await apply.getByRole("button", { name: "Submit request" }).click();
  await expect(emp.getByRole("status", { name: "Leave requested" }).first()).toContainText("is waiting for approval");
  // Overlapping dates are refused, with words.
  await emp.getByRole("button", { name: "Apply leave" }).click();
  apply = emp.getByRole("dialog", { name: "Apply leave" });
  await apply.getByLabel("Leave type", { exact: true }).selectOption({ label: typeName });
  await apply.getByLabel("From").fill("2027-01-06");
  await apply.getByLabel("To").fill("2027-01-06");
  await expect(apply.getByText("1 day counted")).toBeVisible({ timeout: 15_000 });
  await apply.getByRole("button", { name: "Submit request" }).click();
  await expect(apply.getByRole("alert")).toContainText("already have leave");
  // A second, separate day.
  await apply.getByLabel("From").fill("2027-01-11");
  await apply.getByLabel("To").fill("2027-01-11");
  await expect(apply.getByText("1 day counted")).toBeVisible({ timeout: 15_000 });
  await apply.getByRole("button", { name: "Submit request" }).click();
  await expect(emp.getByRole("status", { name: "Leave requested" }).first()).toContainText("is waiting for approval");

  // The administrator decides: reject needs a reason.
  await admin.goto("/team/approvals");
  // The inbox opens on the first tab with something waiting (Timesheets first, UX-C-018).
  await admin.getByRole("main").getByRole("button", { name: /^Leave/ }).click({ timeout: 15_000 });
  const inbox = admin.getByRole("list", { name: "Waiting for your decision" });
  await expect(inbox).toContainText(`Trip ${run}`, { timeout: 15_000 });
  await inbox.getByRole("button", { name: `Reject ${c.name}'s ${typeName.toLowerCase()} for Mon 11 Jan` }).click();
  const reject = admin.getByRole("dialog", { name: "Reject request" });
  await reject.getByLabel("Reason").fill(`Audit week ${run}`);
  await reject.getByRole("button", { name: "Reject" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(admin.getByRole("status", { name: "Request rejected" })).toContainText("Rejected");
  await inbox.getByRole("button", { name: `Approve ${c.name}'s ${typeName.toLowerCase()} for Mon 4 – Wed 6 Jan` }).click();
  await expect(admin.getByRole("status", { name: "Request approved" })).toContainText("Approved");

  // The employee sees both decisions and the balance.
  await emp.goto("/leave");
  const table = emp.getByRole("table", { name: "My requests" });
  await expect(table).toContainText(`Audit week ${run}`, { timeout: 15_000 });
  await expect(table.getByRole("row", { name: /Mon 4 – Wed 6 Jan/ })).toContainText("Approved");
  await expect(emp.getByRole("list", { name: /Balances for/ })).toContainText(`${typeName}`);
  await signOut(emp, c.name);
});
