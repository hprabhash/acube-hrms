import { expect, test, type Browser } from "@playwright/test";

// Admin › Integrations › Email sending against the real API (IMP-172; owner decision 2026-12-16 item
// 20). The browser-test server has no SMTP server set up (no email can leave it), so the page says
// "Not set up", sending stays off and cannot be turned on, and no test email is offered. The
// administrator saves the sender; the change is a new version of the email area. The SMTP journey
// itself (test email, turning on, retries) runs in the Go tests against an in-process sink only.
// Each browser project works in its own company (apitest.SeedBrowser). The administrator is Sita
// Settings (settings@), an account of her own (IMP-184, KL-115). Synthetic data only.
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

test("the administrator sees sending off without SMTP and saves the sender", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const page = await as(browser, adminOf(info.project.name));
  await page.goto("/admin/integrations");
  await page.getByRole("main").getByRole("navigation", { name: "Integrations sections" }).getByRole("link", { name: "Email sending" }).click();
  await expect(page).toHaveURL(/\/admin\/integrations\/email-sending$/);
  const main = page.getByRole("main");
  await expect(main).toContainText("Not set up", { timeout: 15_000 });
  await expect(main).toContainText("Payslips are never emailed");
  const on = main.getByRole("switch", { name: "Send notification emails" });
  await expect(on).toHaveAttribute("aria-checked", "false");
  await expect(on).toBeDisabled();
  await expect(main.getByRole("button", { name: /Send test email/ })).toHaveCount(0);

  const name = `People Team ${info.project.name}`;
  await main.getByLabel("From name").fill(name);
  await main.getByLabel("Reply-to address").fill("people-desk@tenant-a.example");
  await main.getByRole("button", { name: "Save" }).click();
  // The outcome is a toast (D-68), outside the page's main region.
  await expect(page.getByRole("status", { name: "Email sending saved" })).toContainText("No notification email is sent while sending is off", { timeout: 15_000 });
  await page.reload();
  await expect(page.getByRole("main").getByLabel("From name")).toHaveValue(name, { timeout: 15_000 });
  await expect(page.getByRole("main")).toContainText("Source: Company setting");
  await expect(page.getByRole("main").getByRole("switch", { name: "Send notification emails" })).toHaveAttribute("aria-checked", "false");
});
