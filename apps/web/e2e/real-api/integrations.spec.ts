import { expect, test, type Browser } from "@playwright/test";

// Admin › Integrations against the real API (IMP-150, IMP-151; ADM-001). The administrator sees
// the true states: email delivery to the demo console, with the last 7 days' counts, and Google
// sign-in on, because the browser-test server stands a local test provider in for Google
// (googlefake; no real Google client or network call). They turn Google sign-in off and on
// again, add and remove a company Google domain (D-36b), and send themselves a test of an email
// template. Each browser project works in its own
// company (apitest.SeedBrowser). The administrator is Sita Settings (settings@), an account of her
// own (IMP-184, KL-115). Synthetic data only.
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

test("the administrator sees the true states, turns Google sign-in off and on, and sends a test email", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const page = await as(browser, adminOf(info.project.name));
  // The menu item on desktop; on a phone the menu is behind its button, so go there directly.
  if (info.project.name.startsWith("desktop")) await page.getByRole("link", { name: "Integrations" }).first().click({ timeout: 15_000 });
  else await page.goto("/admin/integrations");
  await expect(page).toHaveURL(/\/admin\/integrations$/);
  const main = page.getByRole("main");

  const email = main.getByRole("article", { name: "Email delivery" });
  await expect(email).toContainText("Demo console", { timeout: 15_000 });
  await expect(email).toContainText(/Last 7 days: \d+ sent, \d+ waiting, \d+ failed, \d+ not sent/);
  await expect(main.getByRole("article", { name: "Slack" })).toContainText("Not available");
  // IMP-153: the owner's first-release decision (item 20); TRACES keeps its reason.
  await expect(main.getByRole("article", { name: "Slack" })).toContainText("Not in the first release");
  await expect(main.getByRole("article", { name: "eSSL biometric devices" })).toContainText("Owner decision 2026-12-16 (item 20)");
  await expect(main.getByRole("article", { name: "TRACES" })).toContainText("BR-INT-001");
  await expect(main).not.toContainText("Connected");

  const google = main.getByRole("article", { name: "Google sign-in" });
  const allow = google.getByRole("switch", { name: "Allow Google sign-in" });
  await expect(allow).toHaveAttribute("aria-checked", "true");
  await expect(google).toContainText("On");
  await allow.click();
  await expect(google).toContainText("Turned off", { timeout: 15_000 });
  await expect(allow).toHaveAttribute("aria-checked", "false");
  // Other journeys sign in with Google here: turn it back on.
  await allow.click();
  await expect(allow).toHaveAttribute("aria-checked", "true", { timeout: 15_000 });
  await page.reload();
  await expect(main.getByRole("article", { name: "Google sign-in" }).getByRole("switch", { name: "Allow Google sign-in" })).toHaveAttribute("aria-checked", "true", { timeout: 15_000 });

  // D-36b: the company's own Google domains. A personal Google domain is refused on the field; a
  // second domain is added, then removed again (other journeys rely on the company's own one).
  const card = main.getByRole("article", { name: "Google sign-in" });
  const own = info.project.name.startsWith("desktop") ? "tenant-a.example" : "tenant-b.example";
  await expect(card.getByRole("list", { name: "Company domains" })).toContainText(own);
  const field = card.getByLabel("Add a company domain");
  await field.fill("gmail.com");
  await card.getByRole("button", { name: "Add domain" }).click();
  await expect(card).toContainText("can't be used");
  await field.fill(`labs.${own}`);
  await card.getByRole("button", { name: "Add domain" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(page.getByRole("status", { name: "Google domains saved" })).toBeVisible({ timeout: 15_000 });
  await expect(card.getByRole("list", { name: "Company domains" })).toContainText(`labs.${own}`);
  await card.getByRole("button", { name: `Remove labs.${own}` }).click();
  await expect(card.getByRole("list", { name: "Company domains" })).not.toContainText(`labs.${own}`, { timeout: 15_000 });

  await main.getByRole("navigation", { name: "Integrations sections" }).getByRole("link", { name: "Email templates" }).click();
  await expect(page).toHaveURL(/\/admin\/integrations\/email-templates$/);
  const library = main.getByRole("navigation", { name: "Email templates" });
  await library.getByRole("button", { name: /Payslip ready/ }).click({ timeout: 15_000 });
  await main.getByRole("button", { name: "Send test" }).click();
  const sent = page.getByRole("status", { name: "Test sent to your email" });
  await expect(sent).toContainText("with sample data, to the demo console.", { timeout: 15_000 });
  await expect(sent).toContainText("“Your payslip is ready”");
});