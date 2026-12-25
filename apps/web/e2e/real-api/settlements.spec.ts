import { expect, test, type Browser, type Page } from "@playwright/test";

// A full-and-final settlement against the real API (IMP-125, IMP-126b). HELD: it needs seed data
// that apitest.SeedBrowser does not have yet (see IMP-126b as built): in each browser company, a
// leaver "Sana S" with no sign-in, a salary in force on her last working day (payroll settings
// saved, a structure, a salary record), a primary bank account, and an exit confirmed by Hema HR
// whose final last working day is three days before the company's today (so it is ready to
// settle). The journey: Pooja Payroll (pay@, payroll.runs.manage) starts and computes it from
// Payroll runs › Settlements; Charan Checker (chk@, payroll.runs.approve) approves it and downloads
// the statement; Pooja marks it paid; Hema HR (hr@, exits.manage) reads it on the exit sheet's
// Full & final tab and issues the statement, the service certificate and the relieving letter.
// Each browser project works in its own company. The data is fictional.
const PASSWORD = "Correct-Horse-Battery-9";
const LEAVER = "Sana S";

const company = (project: string) => {
  const t = project.startsWith("desktop") ? "tenant-a" : "tenant-b";
  return { pay: `pay@${t}.example`, checker: `chk@${t}.example`, hr: `hr@${t}.example` };
};

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

/** Clicks a PDF button and checks the file: its name and that it is a PDF. */
async function pdf(page: Page, click: () => Promise<void>, name: RegExp) {
  const wait = page.waitForEvent("download");
  await click();
  const file = await wait;
  expect(file.suggestedFilename()).toMatch(name);
  const stream = await file.createReadStream();
  const head = await new Promise<string>((resolve, reject) => {
    stream.once("data", (b) => resolve(Buffer.from(b).subarray(0, 5).toString("latin1")));
    stream.once("error", reject);
  });
  expect(head).toBe("%PDF-");
}

test("payroll settles a leaver, someone else approves, HR issues the statement and letters", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const c = company(info.project.name);

  // Pooja starts and computes the settlement.
  const pay = await as(browser, c.pay);
  const pm = pay.getByRole("main");
  await pay.goto("/payroll/settlements");
  await pm.getByRole("table", { name: "Ready to settle" }).getByRole("button", { name: `Start settlement for ${LEAVER}` }).click({ timeout: 15_000 });
  const start = pay.getByRole("dialog", { name: `Start the settlement for ${LEAVER}` });
  await start.getByRole("button", { name: "Start and compute" }).click();
  await expect(pay).toHaveURL(/\/payroll\/settlements\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  const url = pay.url();
  await expect(pm.getByRole("heading", { level: 1, name: `Settlement · ${LEAVER}` })).toBeVisible({ timeout: 15_000 });
  const statement = pm.getByRole("region", { name: "Settlement", exact: true });
  await expect(statement).toContainText("Net payable");
  await expect(statement).toContainText("Awaiting approval");
  // The maker has no approve code, and the statement waits for approval.
  await expect(pm.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await expect(pm.getByRole("button", { name: "Statement (PDF)" })).toBeDisabled();
  await pm.getByRole("button", { name: "Compute again" }).click();
  await pay.getByRole("dialog", { name: "Compute the settlement again" }).getByRole("button", { name: "Compute" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(pay.getByRole("status", { name: "Settlement computed" })).toContainText("Computed again from today's records. Someone else approves it.", { timeout: 20_000 });

  // Charan approves it and downloads the statement.
  const chk = await as(browser, c.checker);
  const cm = chk.getByRole("main");
  await chk.goto(url);
  await cm.getByRole("button", { name: "Approve" }).click({ timeout: 15_000 });
  await chk.getByRole("dialog", { name: `Approve the settlement for ${LEAVER}?` }).getByRole("button", { name: "Approve and lock" }).click();
  await expect(chk.getByRole("status", { name: "Settlement approved" })).toContainText("Approved and locked. Pay it with the next bank advice, then mark it paid.", { timeout: 20_000 });
  await expect(cm.getByRole("region", { name: "Settlement", exact: true })).toContainText("Approved, to be paid");
  await pdf(chk, () => cm.getByRole("button", { name: "Statement (PDF)" }).click(), /\.pdf$/);

  // Pooja pays it with the bank advice and marks it paid: the exit closes.
  await pay.reload();
  await pm.getByRole("button", { name: "Bank advice (CSV download)" }).click({ timeout: 15_000 });
  await expect(pay.getByRole("status", { name: "Bank advice saved" })).toContainText("Bank advice saved as settlement-bank-advice-", { timeout: 20_000 });
  await pm.getByRole("button", { name: "Mark paid" }).click();
  await pay.getByRole("dialog", { name: `Mark the settlement for ${LEAVER} paid?` }).getByRole("button", { name: "Mark paid" }).click();
  await expect(pay.getByRole("status", { name: "Settlement marked paid" })).toContainText("Marked paid. The exit is closed.", { timeout: 20_000 });
  await pay.goto("/payroll/settlements");
  await expect(pm.getByRole("table", { name: "Settlements" }).getByRole("row").filter({ hasText: LEAVER })).toContainText("Paid", { timeout: 15_000 });

  // Hema HR reads it on the exit sheet and issues the statement and both letters.
  const hr = await as(browser, c.hr);
  const hm = hr.getByRole("main");
  await hr.goto("/hr/exits");
  await hm.getByRole("radio", { name: /^All/ }).click({ timeout: 15_000 });
  await hm.getByRole("table", { name: "Exits" }).getByRole("button", { name: `Open ${LEAVER}` }).click();
  const sheet = hr.getByRole("dialog", { name: LEAVER });
  await sheet.getByRole("tab", { name: "Full & final" }).click({ timeout: 15_000 });
  await expect(sheet.getByRole("region", { name: "Settlement" })).toContainText("Paid", { timeout: 15_000 });
  await pdf(hr, () => sheet.getByRole("button", { name: "Statement (PDF)" }).click(), /^Settlement_statement_.+\.pdf$/);
  const letters = sheet.getByRole("region", { name: "Letters" });
  await pdf(hr, () => letters.getByRole("button", { name: "Service certificate (PDF)" }).click(), /^Service_certificate_.+\.pdf$/);
  await pdf(hr, () => letters.getByRole("button", { name: "Relieving letter (PDF)" }).click(), /^Relieving_letter_.+\.pdf$/);
});
