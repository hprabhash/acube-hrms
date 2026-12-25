import { expect, test, type Browser, type Page } from "@playwright/test";

// Data retention and erasure against the real API (IMP-185, IMP-186; owner decision 2026-12-16 F7):
// Ria, who manages the organisation settings for every branch, sees every category kept indefinitely
// and gives timesheets a period; Era asks to erase Leena's (a former employee's) personal data; Ezra
// approves it, and the request shows what was erased. Each browser project works in its own company
// (apitest.SeedBrowser) over the run's fresh database. Fictional sample data only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { admin: "ria@tenant-a.example", asker: "era@tenant-a.example", approver: "ezra@tenant-a.example" }
    : { admin: "ria@tenant-b.example", asker: "era@tenant-b.example", approver: "ezra@tenant-b.example" };

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

test("the org admin sets a retention period; HR asks for an erasure and another HR person approves it", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const c = company(info.project.name);

  const admin = await as(browser, c.admin);
  const am = admin.getByRole("main");
  await admin.goto("/admin/settings/retention");
  await expect(am.getByText(/Everything is kept indefinitely/)).toBeVisible({ timeout: 15_000 });
  const group = am.getByRole("group", { name: "Timesheets: how long it is kept" });
  await group.getByRole("checkbox").check();
  await group.getByLabel("Timesheets: months kept").fill("84");
  await am.getByRole("button", { name: "Save retention periods" }).click();
  await expect(admin.getByRole("status", { name: "Retention periods saved" })).toContainText("It applies after 7 days.", { timeout: 15_000 });

  const asker = await as(browser, c.asker);
  const km = asker.getByRole("main");
  await asker.goto("/hr/erasure");
  await km.getByRole("button", { name: "New erasure request" }).click({ timeout: 15_000 });
  const dialog = asker.getByRole("dialog", { name: "New erasure request" });
  const picker = dialog.getByLabel("Former employee");
  const leena = await picker.locator("option", { hasText: "Leena L" }).getAttribute("value", { timeout: 15_000 });
  await picker.selectOption(leena!);
  await expect(dialog.getByText("Payroll and wage records")).toBeVisible({ timeout: 15_000 });
  await dialog.getByLabel("Reason").fill("Fictional: asked by the former employee in writing.");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Ask for approval" }).click();
  await expect(asker.getByRole("status", { name: "Erasure requested" })).toContainText("Another HR person approves", { timeout: 15_000 });
  await expect(km.getByRole("button", { name: "Approve and erase" })).toHaveCount(0);

  const approver = await as(browser, c.approver);
  const pm = approver.getByRole("main");
  await approver.goto("/hr/erasure");
  await pm.getByRole("button", { name: "Approve and erase" }).click({ timeout: 15_000 });
  await approver.getByRole("dialog").getByRole("button", { name: "Erase now" }).click();
  await expect(approver.getByRole("status", { name: "Data erased" })).toContainText("Erased.", { timeout: 15_000 });
  await expect(pm.getByText(/^Erased: /)).toContainText("contact details");
});
