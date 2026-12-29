import { expect, test, type Browser, type Page } from "@playwright/test";

// The company's legal details against the real API (IMP-174, IMP-175; owner decision 2026-12-16 item
// 28): Lalit, an organisation settings manager for all branches (apitest.SeedBrowser), opens Admin ›
// Settings › Organisation, a PAN of the wrong shape is refused on its field, and the details save as a
// new version with the PAN upper-cased. Each browser project works in its own company. Fictional values
// only; the signatory changes each run so every run saves a change.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) => (project.startsWith("desktop") ? "legal@tenant-a.example" : "legal@tenant-b.example");

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

test("the org admin enters the company's legal details", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const page = await as(browser, company(info.project.name));
  await page.goto("/admin/settings/organisation");
  const main = page.getByRole("main");
  await expect(main.getByText(/Version \d+ is in force/)).toBeVisible({ timeout: 15_000 });

  await main.getByLabel("Registered name", { exact: true }).fill("Fictional Example Technologies Private Limited");
  await main.getByLabel("Registered address", { exact: true }).fill("No. 1, Example Road\nBengaluru 560038");
  await main.getByLabel("PAN", { exact: true }).fill("AAACF1234");
  await main.getByRole("button", { name: "Save legal details" }).click();
  // Z-28a (D-28 (3)): the message names the holder-status check.
  await expect(main.getByText("Enter the PAN as 10 characters, like AAACA1234F; its 4th letter is the holder's status (C for a company).")).toBeVisible();

  await main.getByLabel("PAN", { exact: true }).fill("aaacf 1234 e");
  await main.getByLabel("EPF establishment code", { exact: true }).fill("KN/BNG/0012345/000");
  await main.getByLabel("Authorised signatory", { exact: true }).fill(`Asha A ${Date.now() % 100000}`);
  await main.getByRole("button", { name: "Save legal details" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Saved as version \d+/ })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel("PAN", { exact: true })).toHaveValue("AAACF1234E");
  await expect(main.getByLabel("EPF establishment code", { exact: true })).toHaveValue("KNBNG0012345000");
});
