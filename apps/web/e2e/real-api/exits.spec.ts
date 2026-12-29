import { expect, test, type Browser, type Page } from "@playwright/test";

// Exits against the real API (IMP-124, IMP-126; seed: apitest.seedBrowserExits): Leela L
// (leaver@...) resigns from My profile › Separation; Devi, her manager, accepts it in the approvals
// inbox's Resignations tab; Hema HR confirms the terms on Exits & settlement; Ravi IT and Pooja
// Payroll clear their items in parallel; Leela sees her clearance move. Each browser project works
// in its own company (apitest.SeedBrowser). The data is fictional.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) => {
  const t = project.startsWith("desktop") ? "tenant-a" : "tenant-b";
  return { leaver: `leaver@${t}.example`, manager: `devi@${t}.example`, hr: `hr@${t}.example`, it: `it@${t}.example`, pay: `pay@${t}.example` };
};

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

/** YYYY-MM-DD, n days from today (the browser's clock; the API checks against the company's). */
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test("Leela resigns, Devi accepts, HR confirms, IT and payroll clear", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const c = company(info.project.name);

  // Leela resigns.
  const leela = await as(browser, c.leaver);
  const lm = leela.getByRole("main");
  await leela.goto("/me/profile/separation");
  await expect(lm.getByRole("heading", { name: "No separation in progress" })).toBeVisible({ timeout: 15_000 });
  await lm.getByRole("button", { name: "Submit resignation" }).click();
  const form = leela.getByRole("dialog", { name: "Submit resignation" });
  await form.getByLabel(/^Proposed last working day/).fill(inDays(45));
  await form.getByRole("radio", { name: "Higher studies" }).click();
  await form.getByLabel("Message to your manager").fill("Thank you for everything. Fictional journey data.");
  await form.getByRole("button", { name: "Submit resignation" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(leela.getByRole("status", { name: "Resignation submitted" })).toContainText("Track the steps on this tab.", { timeout: 20_000 });
  await expect(lm.getByRole("heading", { name: "Resignation submitted · awaiting manager acceptance" })).toBeVisible();

  // Devi accepts it.
  const devi = await as(browser, c.manager);
  const dm = devi.getByRole("main");
  await devi.goto("/team/approvals");
  await dm.getByRole("button", { name: /^Resignations/ }).click({ timeout: 15_000 });
  await dm.getByRole("button", { name: "Accept Leela L's resignation" }).click({ timeout: 15_000 });
  const accept = devi.getByRole("dialog", { name: "Accept resignation" });
  await accept.getByRole("button", { name: "Accept" }).click();
  // Outcomes are toasts (D-68), outside the page's main region; the newest is first.
  await expect(devi.getByRole("status", { name: "Resignation accepted" }).first()).toContainText("Accepted Leela L's resignation.", { timeout: 20_000 });

  // Hema HR confirms the terms.
  const hr = await as(browser, c.hr);
  const hm = hr.getByRole("main");
  await hr.goto("/hr/exits");
  await hm.getByRole("table", { name: "Exits" }).getByRole("button", { name: "Open Leela L" }).click({ timeout: 15_000 });
  const sheet = hr.getByRole("dialog", { name: "Leela L" });
  await sheet.getByRole("button", { name: "Confirm terms" }).click({ timeout: 15_000 });
  const confirm = hr.getByRole("dialog", { name: "Confirm the exit's terms" });
  await confirm.getByRole("button", { name: "Confirm" }).click();
  // The outcome is a toast (D-68), outside the sheet.
  await expect(hr.getByRole("status", { name: "Exit confirmed" })).toBeVisible({ timeout: 20_000 });
  await expect(sheet.getByRole("list", { name: "Clearance" })).toBeVisible();

  // Ravi IT clears IT's item; Pooja Payroll flags finance's, then clears it.
  const ravi = await as(browser, c.it);
  await ravi.goto("/hr/exits");
  await ravi.getByRole("main").getByRole("table", { name: "Exits" }).getByRole("button", { name: "Open Leela L" }).click({ timeout: 15_000 });
  const rs = ravi.getByRole("dialog", { name: "Leela L" });
  await rs.getByRole("button", { name: "Mark IT cleared" }).click({ timeout: 15_000 });
  await expect(ravi.getByRole("status", { name: "IT cleared" })).toBeVisible({ timeout: 20_000 }); // a toast (D-68)

  const pooja = await as(browser, c.pay);
  await pooja.goto("/hr/exits");
  await pooja.getByRole("main").getByRole("table", { name: "Exits" }).getByRole("button", { name: "Open Leela L" }).click({ timeout: 15_000 });
  const ps = pooja.getByRole("dialog", { name: "Leela L" });
  await ps.getByRole("button", { name: "Flag Finance" }).click({ timeout: 15_000 });
  const flag = pooja.getByRole("dialog", { name: "Flag Finance clearance" });
  await flag.getByLabel(/^What is still open/).fill("Travel advance to settle");
  await flag.getByRole("button", { name: "Flag" }).click();
  await expect(pooja.getByRole("status", { name: "Finance flagged" })).toBeVisible({ timeout: 20_000 });
  await ps.getByRole("button", { name: "Mark Finance cleared" }).click();
  await expect(pooja.getByRole("status", { name: "Finance cleared" })).toBeVisible({ timeout: 20_000 });

  // Leela sees her notice and the cleared items.
  await leela.reload();
  await expect(lm.getByRole("heading", { name: /^On notice · last working day/ })).toBeVisible({ timeout: 15_000 });
  const clearance = lm.getByRole("region", { name: "Exit clearance" });
  await expect(clearance.getByRole("listitem").filter({ hasText: /^IT/ })).toContainText("Cleared");
  await expect(clearance.getByRole("listitem").filter({ hasText: /^Finance/ })).toContainText("Cleared");
});
