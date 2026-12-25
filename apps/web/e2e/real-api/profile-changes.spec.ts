import { expect, test, type Browser, type Page } from "@playwright/test";

// Profile changes against the real API (IMP-142, IMP-143; HR-008). Uma U (an employee seeded by
// apitest.SeedBrowser with no bank account) edits her current city at once, then sends a new
// bank account for approval. The journeys' administrator, the company's only holder of
// employees.bank.manage and approvals.decide, reviews it masked in the inbox, reveals the number
// for a reason and approves it. Uma then sees the new primary account, masked, the request
// approved in her history, and a notification. Each browser project works in its own company.
// Synthetic data only: a test bank, a test IFSC and a number made from the run.
const PASSWORD = "Correct-Horse-Battery-9";
const tenant = (project: string) => (project.startsWith("desktop") ? "tenant-a" : "tenant-b");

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

test("an employee's bank change is approved in the inbox and becomes their primary account", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const t = tenant(info.project.name);
  const seed = String(Date.now() % 1_000_000).padStart(6, "0");
  const number = `0000${seed}`;
  const last4 = number.slice(-4);

  // Uma edits her own contact details: saved at once.
  const uma = await as(browser, `uma@${t}.example`);
  // The contact details and what HR holds are on the Personal view (UX-B-021).
  await uma.goto("/me/profile/personal");
  const contact = uma.getByRole("main").getByRole("region", { name: "Contact details" });
  await contact.getByRole("button", { name: "Edit contact details" }).click({ timeout: 15_000 });
  const edit = uma.getByRole("dialog", { name: "Edit contact details" });
  await edit.getByLabel("Current city (optional)").fill(`Madurai ${seed}`);
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(uma.getByRole("status").filter({ hasText: "Contact details saved" })).toBeVisible();
  await expect(contact).toContainText(`Madurai ${seed}`);
  await expect(uma.getByRole("main").getByRole("region", { name: "Held by HR" })).toContainText("Employee ID");

  // She sends a new bank account for approval.
  await uma.goto("/me/profile/bank");
  const main = uma.getByRole("main");
  await main.getByRole("button", { name: "Change bank account" }).click({ timeout: 15_000 });
  const drawer = uma.getByRole("dialog", { name: "Change bank account" });
  await drawer.getByLabel("Bank name").fill("Test Bank");
  await drawer.getByLabel("Account number", { exact: true }).fill(number);
  await drawer.getByLabel("Confirm account number").fill(number);
  await drawer.getByLabel("IFSC").fill("TEST0000001");
  await drawer.getByLabel("Name as per bank").fill("Uma U");
  await drawer.getByRole("radio", { name: "Savings" }).click();
  await drawer.getByRole("checkbox", { name: "Make this my primary account for salary" }).check();
  await drawer.getByRole("button", { name: "Submit for approval" }).click();
  await expect(uma.getByRole("status").filter({ hasText: "Bank change submitted" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Waiting for approval" })).toContainText(`account ending ${last4}`);
  await expect(main.getByRole("button", { name: "Change bank account" })).toBeDisabled();
  await expect(main).not.toContainText(number);
  await uma.goto("/");
  await expect(uma.getByRole("link", { name: /^Notifications/ }).first()).toBeVisible({ timeout: 15_000 });
  const before = await unread(uma);

  // The administrator reviews it masked, reveals the number for a reason, and approves it.
  const admin = await as(browser, `orgadmin@${t}.example`);
  await admin.goto("/team/approvals");
  await admin.getByRole("main").getByRole("button", { name: /^Bank changes/ }).click({ timeout: 15_000 });
  const inbox = admin.getByRole("list", { name: "Waiting for your decision" });
  await expect(inbox).toContainText(`account ending ${last4}`, { timeout: 15_000 });
  await inbox.getByRole("button", { name: "Review Uma U's bank change" }).click();
  const sheet = admin.getByRole("dialog", { name: "Review bank change" });
  await expect(sheet.getByRole("region", { name: "On file now" })).toContainText("None on file");
  await expect(sheet.getByRole("region", { name: "Requested" })).toContainText("Becomes the primary account");
  await expect(sheet).not.toContainText(number);
  await sheet.getByRole("button", { name: "Reveal the full number" }).click();
  await sheet.getByLabel("Reason for revealing").fill("Checking against the bank letter");
  await sheet.getByRole("button", { name: "Reveal" }).click();
  await expect(sheet).toContainText(number);
  await sheet.getByRole("button", { name: "Approve" }).click();
  // Outcomes are toasts (D-68), outside the page's main region; the newest is first.
  await expect(admin.getByRole("status", { name: "Change approved" }).first()).toContainText("Approved Uma U's bank change.");

  // Uma sees the new primary account, masked, the request approved, and a notification.
  await uma.goto("/me/profile/bank");
  const accounts = uma.getByRole("main").getByRole("table", { name: "My bank accounts" });
  await expect(accounts.getByRole("row").filter({ hasText: last4 })).toContainText("Primary", { timeout: 15_000 });
  await expect(accounts.getByRole("row").filter({ hasText: last4 })).toContainText("Verified");
  await expect(uma.getByRole("main").getByRole("table", { name: "My change requests" })).toContainText("Approved");
  await expect(uma.getByRole("main")).not.toContainText(number);
  await uma.reload();
  await expect.poll(() => unread(uma), { timeout: 15_000 }).toBeGreaterThan(before);
  await uma.getByRole("link", { name: /^Notifications/ }).first().click();
  await expect(uma).toHaveURL(/\/notifications$/);
  await expect(uma.getByRole("tabpanel").getByText("Your change request was approved").first()).toBeVisible({ timeout: 15_000 });
});
