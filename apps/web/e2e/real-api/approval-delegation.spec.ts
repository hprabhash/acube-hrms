import { expect, test, type Browser } from "@playwright/test";

// Approval delegation and settings against the real API (IMP-158/159). Arya, who decides approvals,
// delegates hers to Bina from tomorrow, sees it scheduled, and cancels it before it starts; the
// administrator changes the escalation days on Admin › Approvals and sees the source become a
// company setting. Each browser project works in its own company (apitest.SeedBrowser). The
// administrator is Sita Settings (settings@), an account of her own (IMP-184, KL-115). Synthetic
// data only.
const PASSWORD = "Correct-Horse-Battery-9";

const at = (project: string, local: string) => `${local}@${project.startsWith("desktop") ? "tenant-a" : "tenant-b"}.example`;

async function as(browser: Browser, identifier: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

const isoDay = (offset: number) => {
  // The company's today in Asia/Kolkata, plus offset days.
  const d = new Date(Date.now() + 330 * 60_000);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

test("an approver delegates for a date range and cancels it before it starts", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const page = await as(browser, at(info.project.name, "arya"));
  await page.goto("/team/approvals");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Delegate approvals" }).click({ timeout: 15_000 });
  const dialog = page.getByRole("dialog", { name: "Delegate approvals" });
  await dialog.getByLabel("Delegate to").selectOption({ label: "Bina Backup" });
  await dialog.getByLabel("From").fill(isoDay(1));
  await dialog.getByLabel("Until").fill(isoDay(3));
  await dialog.getByLabel("Reason").fill("Family function out of town");
  await dialog.getByRole("button", { name: "Delegate" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(page.getByRole("status").filter({ hasText: "Bina Backup decides your approvals" })).toBeVisible({ timeout: 15_000 });
  const list = main.getByRole("list", { name: "Your delegations" });
  await expect(list).toContainText("Scheduled");
  await list.getByRole("button", { name: /Cancel the delegation to Bina Backup/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Delegation cancelled" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("list", { name: "Your delegations" })).toHaveCount(0);
});

test("the administrator changes the escalation days on Admin › Approvals", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const page = await as(browser, at(info.project.name, "settings"));
  await page.goto("/admin/approvals");
  const main = page.getByRole("main");
  const escalation = main.getByLabel("Escalate to HR after (working days)");
  await expect(escalation).toBeVisible({ timeout: 15_000 });
  const next = (await escalation.inputValue()) === "6" ? "5" : "6";
  await escalation.fill(next);
  await main.getByRole("button", { name: "Save" }).click();
  // The outcome is a toast (D-68), outside the page's main region.
  await expect(page.getByRole("status").filter({ hasText: "Approval settings saved" })).toBeVisible({ timeout: 15_000 });
  await expect(main).toContainText("Source: Company setting");
  await expect(escalation).toHaveValue(next);
});
