import { expect, test, type Browser } from "@playwright/test";

// Admin › Policy settings against the real API (IMP-152). The administrator sees every area with
// its version and source, locks Help desk with a reason, finds the help desk settings
// refused while it is locked, then unlocks it and opens the history. Each browser project works in
// its own company (apitest.SeedBrowser). The administrator is Sita Settings (settings@), an account
// of her own (IMP-184, KL-115). Synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";

const adminOf = (project: string) => (project.startsWith("desktop") ? "settings@tenant-a.example" : "settings@tenant-b.example");

async function as(browser: Browser, identifier: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

test("the administrator locks an area with a reason, sees its owners refused, and unlocks it", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const page = await as(browser, adminOf(info.project.name));
  if (info.project.name.startsWith("desktop")) await page.getByRole("link", { name: "Policy settings" }).first().click({ timeout: 15_000 });
  else await page.goto("/admin/policy-settings");
  await expect(page).toHaveURL(/\/admin\/policy-settings$/);
  const main = page.getByRole("main");

  const payroll = main.getByRole("article", { name: "Payroll settings and salary components" });
  await expect(payroll).toContainText("Owner-approved; awaiting adviser confirmation", { timeout: 15_000 });
  const helpdesk = main.getByRole("article", { name: "Help desk" });
  await expect(helpdesk).toContainText("Not locked");

  await helpdesk.getByRole("button", { name: "Lock" }).click();
  const dialog = page.getByRole("dialog", { name: "Lock help desk?" });
  await dialog.getByLabel("Reason").fill("Year-end review of the targets");
  await dialog.getByRole("button", { name: "Lock" }).click();
  await expect(helpdesk).toContainText("Locked by", { timeout: 15_000 });
  await expect(helpdesk).toContainText("Year-end review of the targets");

  // The owning screen is read-only while the area is locked, and says why (Z-52e: the lock shows
  // before a save, so no change can be attempted; the API still refuses one).
  await page.goto("/helpdesk/settings");
  await expect(page.getByRole("main")).toContainText("Locked by", { timeout: 15_000 });
  await expect(page.getByRole("main")).toContainText("Year-end review of the targets");
  await expect(page.getByRole("spinbutton", { name: "Urgent" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save settings" })).toHaveCount(0);
  await page.goto("/admin/policy-settings");
  await expect(helpdesk).toContainText("Locked by", { timeout: 15_000 });
  await helpdesk.getByRole("button", { name: "Unlock" }).click();
  const un = page.getByRole("dialog", { name: "Unlock help desk?" });
  await un.getByLabel("Reason").fill("Review finished");
  await un.getByRole("button", { name: "Unlock" }).click();
  await expect(helpdesk).toContainText("Not locked", { timeout: 15_000 });

  await main.getByRole("article", { name: "Attendance rules and shifts" }).getByRole("button", { name: "History" }).click();
  const history = page.getByRole("dialog", { name: "Attendance rules and shifts: history" });
  await expect(history.getByRole("listitem").first()).toContainText("Grace minutes", { timeout: 15_000 });
});