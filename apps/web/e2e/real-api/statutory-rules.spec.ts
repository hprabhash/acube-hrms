import { expect, test, type Browser, type Page } from "@playwright/test";

// Statutory rules against the real API (Z-20; owner decision D-10). Pooja Payroll (pay@,
// payroll.settings.manage) adds a version of the statutory bonus from 1 April 2027 with its source,
// reliability and reason; Arun Adviser (adviser@, payroll.statutory.confirm) confirms and locks it;
// Pooja then sees the bonus locked and can no longer add a version. Arun also confirms the ESI
// contribution register's format (KL-153); the ECR stays unconfirmed for statutory-filings.spec.ts,
// which reads it. The version starts after every
// month the other journeys pay and no run computes a bonus, so they are unaffected. Each browser
// project works in its own company. The data is fictional and the values are not statutory claims.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) => (project.startsWith("desktop") ? "tenant-a.example" : "tenant-b.example");

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

test("payroll adds a statutory rule version and the payroll adviser confirms and locks it", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const pay = await as(browser, `pay@${company(info.project.name)}`);
  await pay.goto("/payroll/settings");
  await pay.getByRole("main").getByRole("link", { name: "Statutory rules" }).click();
  let main = pay.getByRole("main");
  await main.getByRole("tab", { name: "Bonus" }).click({ timeout: 15_000 });
  let panel = main.getByRole("tabpanel");
  await expect(panel.getByRole("heading", { name: "Statutory bonus" })).toBeVisible();
  await expect(panel.getByText("Owner-approved; awaiting adviser confirmation").first()).toBeVisible();

  await panel.getByRole("button", { name: "Add a version" }).click();
  const dialog = pay.getByRole("dialog", { name: "New version: Statutory bonus" });
  await dialog.getByLabel("From").fill("2027-04-01");
  await expect(dialog.getByLabel("Eligible up to wages of (₹)")).toHaveValue("21000.00");
  await dialog.getByLabel("Source").fill("Example notification (browser test)");
  await dialog.getByLabel("Reliability").selectOption("P");
  await dialog.getByLabel("Why it changes").fill("The browser journey's example version");
  await dialog.getByRole("button", { name: "Save version" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(pay.getByRole("status").filter({ hasText: "Version saved" })).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByRole("table")).toContainText("1 Apr 2027");
  await expect(panel.getByRole("table")).toContainText("Company");

  // The adviser finds the rules through Payroll settings, then confirms the new version.
  const adviser = await as(browser, `adviser@${company(info.project.name)}`);
  await adviser.goto("/payroll/settings");
  await adviser.getByRole("main").getByRole("link", { name: "Open the statutory rules" }).click();
  main = adviser.getByRole("main");
  await main.getByRole("tab", { name: "Bonus" }).click({ timeout: 15_000 });
  panel = main.getByRole("tabpanel");
  await panel.getByRole("button", { name: "Show the version from 1 Apr 2027" }).click();
  await panel.getByRole("button", { name: "Confirm and lock" }).click();
  const confirm = adviser.getByRole("dialog", { name: "Confirm and lock: Statutory bonus" });
  await expect(confirm).toContainText("only a payroll adviser can change it");
  await confirm.getByRole("button", { name: "Confirm and lock" }).click();
  await expect(confirm).toBeHidden({ timeout: 15_000 });
  await expect(panel.getByRole("table")).toContainText("Confirmed on");

  // The file formats: Arun confirms the ESI contribution register for the company.
  await main.getByRole("tab", { name: "File formats" }).click();
  await panel.getByRole("button", { name: "Confirm ESI contribution register (not an upload file)" }).click();
  const format = adviser.getByRole("dialog", { name: "Confirm the format: ESI contribution register (not an upload file)" });
  await format.getByRole("button", { name: "Confirm the format" }).click();
  await expect(format).toBeHidden({ timeout: 15_000 });
  await expect(panel.getByRole("listitem").filter({ hasText: "ESI contribution register" })).toContainText("Confirmed by Arun Adviser on");
  await expect(panel.getByRole("listitem").filter({ hasText: "EPFO ECR 2.0, regular return" })).toContainText("Owner-approved; awaiting adviser confirmation");

  // Locked: Pooja may no longer add a version of the bonus.
  await pay.reload();
  await pay.getByRole("main").getByRole("tab", { name: "Bonus" }).click({ timeout: 15_000 });
  panel = pay.getByRole("main").getByRole("tabpanel");
  await expect(panel.getByRole("note")).toContainText("Only a payroll adviser may change it");
  await expect(panel.getByRole("button", { name: "Add a version" })).toHaveCount(0);
});
