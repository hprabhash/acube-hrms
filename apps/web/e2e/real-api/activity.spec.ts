import { expect, test, type Page } from "@playwright/test";

// The audit log and notifications against the real API (15-03, 01-05; AUD-001, NOTIF-001,
// NOTIF-003): an administrator with audit.view for all branches adds a client, finds the
// client.created event in the audit log and opens it, then sees the bell, the inbox and the
// mandatory preferences in My profile. With audit.export it exports the log to CSV and downloads it (Z-09a). Each browser project works in its own company. The
// administrator is Pranav Projects (projects@), an account of his own (IMP-184, KL-115). Synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";
const admin = (project: string) => (project.startsWith("desktop") ? "projects@tenant-a.example" : "projects@tenant-b.example");

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("an administrator finds a change in the audit log and reads their notifications", async ({ page }, info) => {
  test.setTimeout(120_000);
  const run = `A${info.project.name.startsWith("desktop") ? "D" : "M"}${Date.now() % 1000000}`;
  await signIn(page, admin(info.project.name));
  await expect(page).toHaveURL(/\/$/);

  // A change worth auditing.
  await page.goto("/projects?tab=clients");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Add client" }).click({ timeout: 15_000 });
  const add = page.getByRole("dialog", { name: "Add client" });
  await add.getByLabel("Client name").fill(`Audited ${run}`);
  await add.getByLabel("Client code").fill(run);
  await add.getByRole("button", { name: "Add client" }).click();
  await expect(main.getByRole("table", { name: "Clients" })).toContainText(`Audited ${run}`);

  // The audit log shows it, newest first, with who did it.
  await page.goto("/audit");
  await main.getByLabel("Action", { exact: true }).fill("client.created", { timeout: 15_000 });
  await main.getByRole("button", { name: "Apply" }).click();
  const events = main.getByRole("table", { name: "Audit events" });
  const first = events.getByRole("row").nth(1);
  await expect(first).toContainText("client.created", { timeout: 15_000 });
  await expect(first).toContainText("Pranav Projects");
  await first.getByRole("button", { name: "View client.created" }).click();
  const detail = page.getByRole("dialog", { name: "client.created" });
  await expect(detail).toContainText("client ·");
  await page.keyboard.press("Escape");

  // A filter with nothing to find, then cleared.
  await main.getByLabel("Action", { exact: true }).fill("payroll.locked");
  await main.getByRole("button", { name: "Apply" }).click();
  await expect(main.getByText("No events match these filters")).toBeVisible();
  await main.getByRole("button", { name: "Clear filters" }).click();
  await expect(events).toBeVisible();

  // Z-09a (D-08): the client.created events export to CSV in the background; the file is theirs to
  // download.
  await main.getByLabel("Action", { exact: true }).fill("client.created");
  await main.getByRole("button", { name: "Apply" }).click();
  await expect(first).toContainText("client.created", { timeout: 15_000 });
  await main.getByRole("button", { name: "Export log" }).click();
  await expect(main.getByText("Audit export ready")).toBeVisible({ timeout: 30_000 });
  const [csv] = await Promise.all([page.waitForEvent("download"), main.getByRole("button", { name: "Download CSV" }).click()]);
  expect(csv.suggestedFilename()).toMatch(/^audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
  await main.getByRole("button", { name: "Clear filters" }).click();
  await expect(events).toBeVisible();

  // The bell leads to the inbox; its Preferences lead to My profile, where the mandatory emails
  // are locked on (IMP-136).
  await page.getByRole("link", { name: /^Notifications/ }).click();
  await expect(page).toHaveURL(/\/notifications$/);
  await expect(main.getByRole("tabpanel").getByRole("list").first().or(main.getByText("You're all caught up"))).toBeVisible({ timeout: 15_000 });
  await main.getByRole("link", { name: "Preferences" }).click();
  const prefs = main.getByRole("table", { name: "Notification preferences" });
  await expect(prefs.getByRole("switch", { name: "Security and sign-in, email" })).toBeDisabled({ timeout: 15_000 });
});
