import { expect, test, type Browser, type Page } from "@playwright/test";

// Accessories against the real API (IMP-168, IMP-169; AST-007, AST-005): an IT administrator adds
// an accessory with its stock and issues one to an employee, who sees it on My assets; the
// administrator records it lost with a note, and it leaves the employee's list without going back
// in stock. Each browser project works in its own company (apitest.SeedBrowser). Synthetic data
// only; the name carries the run.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { admin: "it@tenant-a.example", login: "devi@tenant-a.example", person: "Devi D · ATS-000900", name: "Devi D" }
    : { admin: "it@tenant-b.example", login: "devi@tenant-b.example", person: "Devi D · TBX-000900", name: "Devi D" };

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

test("an accessory from stock to the employee, then lost with a note", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const c = company(info.project.name);
  const name = `Test mouse ${Date.now().toString(36).toUpperCase()}`;

  const admin = await as(browser, c.admin);
  await admin.goto("/assets/accessories");
  await admin.getByRole("button", { name: "Add accessory" }).click({ timeout: 15_000 });
  let dialog = admin.getByRole("dialog", { name: "Add accessory" });
  await dialog.getByLabel(/^Name/).fill(name);
  await expect(dialog.getByRole("option", { name: "Mouse" })).toBeAttached({ timeout: 15_000 });
  await dialog.getByLabel(/^Category/).selectOption({ label: "Mouse" });
  await dialog.getByLabel(/^In stock/).fill("3");
  await dialog.getByRole("button", { name: "Add accessory" }).click();
  const main = admin.getByRole("main");
  await expect(main.getByRole("heading", { name })).toBeVisible({ timeout: 15_000 });
  await expect(main).toContainText("3 in stock");

  await main.getByRole("button", { name: "Issue" }).click();
  dialog = admin.getByRole("dialog", { name: `Issue ${name}` });
  await expect(dialog.getByRole("option", { name: c.person })).toBeAttached({ timeout: 15_000 });
  await dialog.getByLabel(/^Person/).selectOption({ label: c.person });
  await dialog.getByRole("button", { name: "Issue" }).click();
  await expect(admin.getByRole("status", { name: "Accessory issued" })).toContainText(`Issued 1 ${name} to ${c.name}.`);
  await expect(main).toContainText("2 in stock");

  const employee = await as(browser, c.login);
  await employee.goto("/me/assets");
  await expect(employee.getByRole("list", { name: "Your accessories" })).toContainText(name, { timeout: 15_000 });

  await main.getByRole("button", { name: `Record return of 1 from ${c.name}` }).click();
  dialog = admin.getByRole("dialog", { name: `Record the return of ${name}` });
  await dialog.getByLabel(/^What came back/).selectOption("lost");
  await dialog.getByRole("button", { name: "Record return" }).click();
  await expect(dialog).toContainText("loss or damage is recorded with a note");
  await dialog.getByLabel(/^What happened/).fill("Left on the train; HR to decide");
  await dialog.getByRole("button", { name: "Record return" }).click();
  await expect(admin.getByRole("status", { name: "Outcome recorded" })).toContainText(`Recorded as lost for ${c.name}, with your note.`);
  await expect(main).toContainText("2 in stock");
  await expect(main.getByRole("table", { name: "Issued to" })).toContainText("Left on the train");

  await employee.reload();
  await expect(employee.getByRole("main")).not.toContainText(name, { timeout: 15_000 });
});