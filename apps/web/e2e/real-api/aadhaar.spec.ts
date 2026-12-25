import { expect, test, type Browser, type Page } from "@playwright/test";

// The Aadhaar last 4 digits against the real API (IMP-170, IMP-171; owner decision 2026-12-16 F6):
// Devi reads the notice on My profile › Bank & IDs, a full number is refused, and she saves her last
// 4 digits with her consent; HR finds her in the directory and sees them masked on the Overview with
// her consent; Devi removes them again (consent withdrawn), so the spec can run again. Each browser
// project works in its own company (apitest.SeedBrowser). HR is Dina Documents (docs@), an account
// of her own (IMP-184, KL-115). Synthetic digits only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { employee: "devi@tenant-a.example", hr: "docs@tenant-a.example" }
    : { employee: "devi@tenant-b.example", hr: "docs@tenant-b.example" };

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

test("Devi gives her last 4 Aadhaar digits with consent, and HR sees them masked", async ({ browser }, info) => {
  test.setTimeout(150_000);
  const c = company(info.project.name);
  const last4 = String(1000 + (Date.now() % 9000));

  const devi = await as(browser, c.employee);
  await devi.goto("/me/profile/bank");
  const card = devi.getByRole("region", { name: "Aadhaar" });
  const add = card.getByRole("button", { name: /^(Add last 4 digits|Change)$/ });
  await add.click({ timeout: 15_000 });
  const dialog = devi.getByRole("dialog", { name: /Aadhaar last 4 digits/ });
  await expect(dialog).toContainText("The full number is never stored.");
  await dialog.getByLabel("Last 4 digits").fill(`23456789${last4}`);
  await dialog.getByLabel(/I have read the notice and consent/).check();
  await dialog.getByRole("button", { name: "Save with consent" }).click();
  await expect(dialog.getByText("Enter only the last 4 digits, not the full Aadhaar number.")).toBeVisible();
  await dialog.getByLabel("Last 4 digits").fill(last4);
  await dialog.getByRole("button", { name: "Save with consent" }).click();
  // Outcomes are toasts (D-68), outside the card and the page's main region.
  await expect(devi.getByRole("status", { name: "Aadhaar saved" })).toContainText("saved with the consent", { timeout: 15_000 });
  await expect(card).toContainText(`XXXX XXXX ${last4}`);
  await expect(card).toContainText("You gave consent");

  const hr = await as(browser, c.hr);
  const hm = hr.getByRole("main");
  await hr.goto("/hr/employees");
  await hm.getByLabel("Search employees").fill("Devi");
  await hm.getByLabel("Search employees").press("Enter");
  // The table, or the cards under 720px (UX-B-014): both are named Employees. Exact, so "View Devi D" is not matched.
  await hm.getByLabel("Employees", { exact: true }).getByRole("link", { name: "Devi D", exact: true }).click({ timeout: 15_000 });
  // The Aadhaar card is on the Personal tab (UX-B-018).
  await hm.getByRole("tab", { name: "Personal" }).click({ timeout: 15_000 });
  const theirs = hm.getByRole("region", { name: "Aadhaar" });
  await expect(theirs).toContainText(`XXXX XXXX ${last4}`, { timeout: 15_000 });
  await expect(theirs).toContainText("The employee gave consent");

  await card.getByRole("button", { name: "Remove" }).click();
  await devi.getByRole("dialog", { name: "Remove Aadhaar digits" }).getByRole("button", { name: "Remove" }).click();
  await expect(card.getByText("Not on file")).toBeVisible({ timeout: 15_000 });
});