import { expect, test, type Page } from "@playwright/test";

// Master data and grades against the real API (IMP-145; ORG-005, ORG-006): a structure manager
// for every branch adds, renames and hides a bank, adds a grade and links a designation to it;
// a payroll reader sees the same lists read-only. Each project signs in to its own company.
// Synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { domain: "tenant-a.example", tag: "Vellore", code: "QA1", other: "Erode" }
    : { domain: "tenant-b.example", tag: "Erode", code: "QB1", other: "Vellore" };

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
}

test("a structure manager adds, renames and hides a bank, and grades a designation", async ({ page }, info) => {
  test.setTimeout(90_000);
  const c = company(info.project.name);
  await signIn(page, `lists@${c.domain}`);
  await page.goto("/organisation/structure?tab=lists");
  const main = page.getByRole("main");
  await main.getByRole("navigation", { name: "Master data" }).getByRole("button", { name: /^Banks/ }).click();
  const card = main.getByRole("region", { name: "Banks" });

  const bank = `${c.tag} Co-operative Bank`;
  await card.getByRole("textbox", { name: "New value" }).fill(bank);
  await card.getByRole("button", { name: "Add value" }).click();
  await expect(card.getByRole("cell", { name: bank, exact: true })).toBeVisible();
  // The same name in another case is refused before it is sent.
  await card.getByRole("textbox", { name: "New value" }).fill(bank.toUpperCase());
  await card.getByRole("button", { name: "Add value" }).click();
  await expect(card.getByText(`${bank} is already in the list.`)).toBeVisible();
  await card.getByRole("textbox", { name: "New value" }).fill("");

  const renamed = `${c.tag} Urban Co-operative Bank`;
  await card.getByRole("button", { name: `Rename ${bank}` }).click();
  const dialog = page.getByRole("dialog", { name: `Rename ${bank}` });
  await dialog.getByRole("textbox", { name: "Value" }).fill(renamed);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(card.getByRole("cell", { name: renamed, exact: true })).toBeVisible();

  await card.getByRole("switch", { name: `${renamed} active` }).click();
  await expect(card.getByRole("switch", { name: `${renamed} active` })).toHaveAttribute("aria-checked", "false");
  await page.reload();
  await main.getByRole("navigation", { name: "Master data" }).getByRole("button", { name: /^Banks/ }).click();
  const row = main.getByRole("region", { name: "Banks" }).getByRole("row").filter({ hasText: renamed });
  await expect(row).toContainText("Hidden");
  // The other company's bank never shows here.
  await expect(main.getByText(`${c.other} Urban Co-operative Bank`)).toHaveCount(0);

  // A grade, then a designation linked to it.
  await main.getByRole("link", { name: "Designations & grades" }).click();
  await expect(page).toHaveURL(/tab=designations/);
  await main.getByRole("button", { name: "Add grade" }).click();
  let form = page.getByRole("dialog", { name: "Add grade" });
  await form.getByLabel(/Grade code/).fill(c.code);
  await form.getByLabel("Band name").fill("Field survey");
  await form.getByLabel("Level").fill("4");
  await form.getByRole("button", { name: "Save grade" }).click();
  await expect(form).toBeHidden();
  const grades = main.getByRole("table", { name: "Grades" });
  await expect(grades.getByRole("rowheader", { name: `${c.code} Field survey` })).toBeVisible();
  await expect(grades.getByRole("row").filter({ hasText: `${c.code} Field survey` })).toContainText("Pay data · set in Payroll settings"); // since Z-41b the band is payroll's

  const title = `Surveyor ${c.code}`;
  await main.getByRole("button", { name: "Add designation" }).click();
  form = page.getByRole("dialog", { name: "Add designation" });
  await form.getByLabel("Name").fill(title);
  await form.getByRole("button", { name: "Add designation" }).click();
  await expect(form).toBeHidden();
  await main.getByRole("button", { name: `Edit ${title}` }).click();
  form = page.getByRole("dialog", { name: `Edit ${title}` });
  await form.getByLabel("Grade").selectOption({ label: `${c.code} Field survey` });
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form).toBeHidden();
  await expect(main.getByRole("table", { name: "Designations" }).getByRole("row").filter({ hasText: title })).toContainText(`${c.code} Field survey`);
  await expect(grades.getByRole("row").filter({ hasText: `${c.code} Field survey` })).toContainText(title);
});

test("a payroll reader sees master data and grades read-only", async ({ page }, info) => {
  const c = company(info.project.name);
  await signIn(page, `pari@${c.domain}`);
  await page.goto("/organisation/structure?tab=lists");
  const main = page.getByRole("main");
  await main.getByRole("navigation", { name: "Master data" }).getByRole("button", { name: /^Banks/ }).click();
  const card = main.getByRole("region", { name: "Banks" });
  await expect(card.getByRole("heading", { name: "Banks" })).toBeVisible();
  await expect(card.getByRole("textbox", { name: "New value" })).toHaveCount(0);
  await expect(card.getByRole("switch")).toHaveCount(0);
  await expect(card.getByRole("button", { name: /Rename|suggested/ })).toHaveCount(0);
  await main.getByRole("navigation", { name: "Master data" }).getByRole("button", { name: /Help desk routing/ }).click();
  await expect(main.getByRole("table", { name: "Help desk routing" })).toBeVisible();
  await main.getByRole("link", { name: "Designations & grades" }).click();
  await expect(main.getByRole("table", { name: "Grades" }).or(main.getByText("No grades yet"))).toBeVisible();
  await expect(main.getByRole("button", { name: "Add grade" })).toHaveCount(0);
});
