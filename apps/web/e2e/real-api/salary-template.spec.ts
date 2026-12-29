import { expect, test, type Browser, type Page } from "@playwright/test";

// The pay cycle and the salary structure template against the real API (IMP-162, IMP-163; owner
// decisions 2026-12-16 items 7 and 8): the payroll person sets the inputs cutoff to the 20th and
// marks the city not a metro (a Basic of 80% is refused before sending, as Special allowance would
// be negative), sees both kept after a reload, then builds a structure from the template with a
// ₹50,000 gross and reads its split: Basic ₹25,000, HRA ₹10,000 (40% of Basic), Special allowance
// ₹15,000 and gratuity ₹1,203. Runs after payroll.spec.ts, which expects unsaved settings; each
// browser project works in its own company (apitest.SeedBrowser). Values are provisional
// defaults; synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) => (project.startsWith("desktop") ? "tenant-a.example" : "tenant-b.example");

async function as(browser: Browser, identifier: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

// The template needs active BASIC, HRA and SPECIAL earnings; payroll.spec.ts adds two of them.
async function ensureComponent(page: Page, code: string, name: string, pfWages: "wages" | "excluded") {
  const table = page.getByRole("table", { name: "Salary components" });
  // The table renders once its rows have loaded; count() does not wait, so wait for it first
  // (IMP-184: under load the count ran before the load and a second BASIC was refused).
  await expect(table).toBeVisible({ timeout: 15_000 });
  if ((await table.getByRole("cell", { name: code, exact: true }).count()) > 0) return;
  await page.getByRole("button", { name: "Add component" }).click();
  const d = page.getByRole("dialog", { name: "Add a salary component" });
  await d.getByLabel("Code", { exact: true }).fill(code);
  await d.getByLabel("Name", { exact: true }).fill(name);
  await d.getByLabel("PF wages").selectOption(pfWages);
  await d.getByRole("button", { name: "Add component" }).click();
  await expect(d).toBeHidden();
  await expect(table.getByRole("cell", { name: code, exact: true })).toBeVisible();
}

test("the payroll person sets the cutoff and template, and builds a structure from it", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const run = Date.now().toString(36).slice(-5);
  const pay = await as(browser, `pay@${company(info.project.name)}`);
  await pay.goto("/payroll/settings");
  const main = pay.getByRole("main");
  await expect(main.getByLabel("Inputs cutoff")).toHaveValue("25", { timeout: 15_000 });
  await expect(main.getByText(/last working day of the month, by the company's working week/i)).toBeVisible();

  await main.getByLabel("Inputs cutoff").selectOption("20");
  await main.getByLabel("Our city counts as a metro for HRA").uncheck();
  await main.getByLabel("Basic (% of monthly gross)").fill("80");
  await main.getByRole("button", { name: "Save settings" }).click();
  await expect(main.getByText(/Special allowance would be negative/).first()).toBeVisible();
  await main.getByLabel("Basic (% of monthly gross)").fill("50");
  await main.getByRole("button", { name: "Save settings" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(pay.getByRole("status").filter({ hasText: "Settings saved" })).toBeVisible({ timeout: 15_000 });

  await pay.reload();
  await expect(main.getByLabel("Inputs cutoff")).toHaveValue("20", { timeout: 15_000 });
  await expect(main.getByText("Basic 50% of monthly gross; HRA 40% of Basic; Special allowance the balance.")).toBeVisible();
  await ensureComponent(pay, "BASIC", "Basic", "wages");
  await ensureComponent(pay, "HRA", "House rent allowance", "excluded");
  await ensureComponent(pay, "SPECIAL", "Special allowance", "excluded");

  await pay.goto("/payroll/salary");
  await main.getByRole("button", { name: "From the template" }).click({ timeout: 15_000 });
  const d = pay.getByRole("dialog", { name: "A structure from the template" });
  const name = `Template staff ${run}`;
  await d.getByLabel("Name", { exact: true }).fill(name);
  await d.getByLabel("Monthly gross to show (₹, optional)").fill("50000");
  await d.getByRole("button", { name: "Add structure" }).click();
  const done = d.getByRole("status");
  await expect(done).toContainText("Basic 50% of gross, HRA 40% of Basic, Special allowance the balance.", { timeout: 15_000 });
  await expect(done).toContainText("₹25,000");
  await expect(done).toContainText("₹10,000");
  await expect(done).toContainText("₹15,000");
  await expect(done).toContainText("₹1,203");
  await d.getByRole("button", { name: "Done" }).click();
  await expect(d).toBeHidden();
  const rules = main.getByRole("table", { name: `${name}: components` });
  // IMP-190: built while employer costs are inside CTC, the structure's percentages are of the gross
  // left after them, and a CTC preview sets the employer's PF and gratuity aside first.
  await expect(rules).toContainText("50% of gross", { timeout: 15_000 });
  await expect(rules).toContainText("40% of Basic");
  await expect(main.getByText(/CTC includes the employer's PF, ESI where it applies, and gratuity/)).toBeVisible();
  await main.getByLabel("Annual CTC (₹)").fill("600000");
  await main.getByRole("button", { name: "Preview" }).click();
  const preview = main.getByRole("table", { name: "Preview for ₹6,00,000 a year" });
  await expect(preview.getByRole("rowheader", { name: "Monthly gross" })).toBeVisible({ timeout: 15_000 });
  await expect(preview.getByRole("rowheader", { name: "Employer PF" })).toBeVisible();
  await expect(preview.getByRole("rowheader", { name: "Gratuity provision" })).toBeVisible();
});
