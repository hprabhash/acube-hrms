import { expect, test, type Page } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The platform zone (IMP-130; SuperAdmin.dc.html, Companies.dc.html and the 16-05-c1, 15-06-c1
// overlays) at every size and theme: the sign-in page, the overview, the companies table, cards,
// add-company drawer and company sheet, and the audit log. Layout and accessibility over
// e2e/mock-api.mjs data (the longest company name included); behaviour is covered by the component
// tests and the real-API journey (e2e/real-api/platform.spec.ts).
const EVIDENCE = "../../.project/implementation/evidence/platform";

async function signInAsPlatform(page: Page, token = "e2e-platform") {
  const url = new URL(test.info().project.use.baseURL ?? "http://localhost:3100");
  await page.context().addCookies([
    { name: "__Host-acube_platform_session", value: token, domain: url.hostname, path: "/", secure: true, httpOnly: true, sameSite: "Lax" },
  ]);
}

test("the platform sign-in page", async ({ page }, info) => {
  await page.goto("/platform/sign-in");
  await expect(page.getByRole("heading", { level: 1, name: "Platform sign-in" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("For ACUBE platform administrators only. Company users sign in on their own page.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-sign-in.png`, fullPage: true });
});

test("a company session does not open the platform zone, and the platform session not the company's", async ({ page }) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/platform");
  await expect(page).toHaveURL(/\/platform\/sign-in$/, { timeout: 15_000 });
  await page.context().clearCookies();
  await signInAsPlatform(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/, { timeout: 15_000 });
});

test("the overview: counts only, three navigation items", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAsPlatform(page);
  await page.goto("/platform");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Platform overview" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Company health" })).toContainText("Sri Venkateswara Agro", { timeout: 15_000 });
  const nav = page.getByRole("navigation", { name: "Platform" });
  await expect(nav.getByRole("link")).toHaveText(["Overview", "Companies", "Audit log"]);
  await expect(page.getByText(/view as/i)).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Needs your attention" })).toContainText("Banyan Retail is suspended");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-overview.png`, fullPage: true });
});

test("companies: table, cards, the add drawer and a company's sheet", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAsPlatform(page);
  await page.goto("/platform/companies");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Companies" })).toContainText("Tidewater Logistics", { timeout: 15_000 });
  await expect(main.getByRole("radiogroup", { name: "Status" }).getByRole("radio")).toHaveText(["All5", "Active4", "Suspended1"]);
  // A phone must not widen its layout to the table (an escaped absolutely positioned child did).
  expect(await page.evaluate(() => window.innerWidth), "layout width").toBe(page.viewportSize()!.width);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-companies.png`, fullPage: true });

  await main.getByRole("radio", { name: "Cards" }).click();
  await expect(main.getByRole("list", { name: "Companies" }).getByRole("listitem")).toHaveCount(5);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-companies-cards.png`, fullPage: true });

  await main.getByRole("button", { name: "Add company" }).first().click();
  const form = page.getByRole("dialog", { name: "Add company" });
  await form.getByRole("button", { name: "Add company" }).click();
  await expect(form.getByText("Company name is required.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-add-company.png` });
  await form.getByRole("button", { name: "Cancel" }).click();

  await main.getByRole("button", { name: "Open Kestrel Labs" }).click();
  const sheet = page.getByRole("dialog", { name: "Kestrel Labs" });
  await expect(sheet.getByRole("tab")).toHaveText(["Overview", "Settings"]);
  await expect(sheet.getByRole("button", { name: "Re-issue invitation" })).toBeVisible();
  // Z-50a: the trial and seats.
  await expect(sheet.getByRole("region", { name: "Trial and seats" })).toContainText("Trial until 15 Jan 2027");
  await expect(sheet.getByRole("region", { name: "Trial and seats" })).toContainText("0 of 25 seats used");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-company-sheet.png` });
  // D-52 part 2 (IMP-394): the network access recovery, its reason form open.
  await sheet.getByRole("button", { name: "Turn off IP allow-list" }).click();
  await expect(sheet.getByRole("button", { name: "Turn off for Kestrel Labs" })).toBeDisabled();
  await expectClean(page);
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await sheet.getByRole("button", { name: "Suspend company" }).click();
  const confirm = page.getByRole("dialog", { name: "Suspend Kestrel Labs?" });
  await expect(confirm.getByLabel("Reason")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-suspend.png` });
});

test("the platform audit log", async ({ page }, info) => {
  await signInAsPlatform(page);
  await page.goto("/platform/audit");
  const table = page.getByRole("main").getByRole("table", { name: "Platform audit log" });
  await expect(table).toContainText("Company suspended", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-audit.png`, fullPage: true });
});

// KL-116 (IMP-389; design 02-07): the open second-administrator requests and the Fulfil dialog.
test("companies: second-admin requests", async ({ page }, info) => {
  await signInAsPlatform(page);
  await page.goto("/platform/companies?tab=second-admin");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Second-administrator requests" })).toBeVisible({ timeout: 15_000 });
  await expect(main).toContainText("recipients are never shown");
  expect(await page.evaluate(() => window.innerWidth), "layout width").toBe(page.viewportSize()!.width);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-second-admin-requests.png`, fullPage: true });
  await main.getByRole("button", { name: /^Fulfil the request for / }).first().click();
  await expect(page.getByRole("dialog")).toContainText("You won't see the address or the token.");
  await expectClean(page);
});

// KL-116 part 2 (IMP-391; design 02-07): the suspension requests and the Suspend company dialog.
test("companies: suspension requests", async ({ page }, info) => {
  await signInAsPlatform(page);
  await page.goto("/platform/companies?tab=suspension");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Suspension requests" })).toBeVisible({ timeout: 15_000 });
  await expect(main).toContainText("The platform never sees who filed a request or whom it concerns");
  expect(await page.evaluate(() => window.innerWidth), "layout width").toBe(page.viewportSize()!.width);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-suspension-requests.png`, fullPage: true });
  await main.getByRole("button", { name: /^Suspend company / }).first().click();
  await expect(page.getByRole("dialog")).toContainText("Everyone in the company is signed out and can't sign in.");
  await expectClean(page);
});
