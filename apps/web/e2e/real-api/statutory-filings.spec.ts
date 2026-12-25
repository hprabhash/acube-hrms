import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";

// Statutory filings against the real API (IMP-178, IMP-179; owner decision 2026-12-16 item 25 and F5).
// Needs payroll.spec.ts in the same run: it approves and pays this month's run in each browser
// company (Kavin K and Nila K). Pooja Payroll (pay@, payroll.runs.manage for all branches) opens
// Payroll › Statutory filings, reads "Verify before filing", saves the run's PT register and ECR
// (no UAN is recorded, so the ECR names both people in its warnings and no empty file is kept), the
// ESI upload (IMP-191) and a Form 130 Part B/C draft for Kavin, each a private export file opened
// through a short link (D-08); then Payroll › Settings › Statutory outputs changes the NCP rounding and saves it.
// Each browser project works in its own company. The data is fictional.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) => (project.startsWith("desktop") ? "tenant-a.example" : "tenant-b.example");

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

test("payroll saves the month's statutory files and a Form 130 draft, each marked verify before filing", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const pay = await as(browser, `pay@${company(info.project.name)}`);
  await pay.goto("/payroll/statutory");
  const main = pay.getByRole("main");
  await expect(main.getByRole("note", { name: "Verify before filing" })).toBeVisible({ timeout: 15_000 });
  const runs = main.getByRole("table", { name: "Approved payroll runs" });
  // The month's regular run (named like "December 2026"), not the off-cycle "Festival bonus · ...".
  const regular = /^[A-Z][a-z]+ \d{4} \(download\)$/;
  const pt = runs.getByRole("button", { name: new RegExp(`^PT register for ${regular.source.slice(1)}`) }).first();
  await expect(pt).toBeVisible({ timeout: 15_000 });

  // The professional tax register: everyone paid, the notice in the file itself.
  const [ptFile] = await Promise.all([pay.waitForEvent("download"), pt.click()]);
  expect(ptFile.suggestedFilename()).toMatch(/^PT_register_\d{4}-\d{2}_VERIFY-BEFORE-FILING\.csv$/);
  const ptText = await readFile((await ptFile.path()) ?? "", "utf8");
  expect(ptText).toContain("Verify before filing.");
  expect(ptText).toContain("Kavin K");
  await expect(main.getByRole("region", { name: "Last file" })).toContainText(/PT register saved as PT_register_/);

  // The ECR: nobody has a UAN recorded, so both are left out and named, and no empty file is
  // kept or downloaded (D-08).
  await runs.getByRole("button", { name: new RegExp(`^ECR for ${regular.source.slice(1)}`) }).first().click();
  const last = main.getByRole("region", { name: "Last file" });
  await expect(last).toContainText("No ECR was saved: nobody paid in this run can be in it.", { timeout: 15_000 });
  await expect(last.getByRole("button", { name: "Download again" })).toHaveCount(0);
  await expect(last).toContainText("Kavin K has no UAN recorded");
  await expect(last).toContainText("Owner-approved; awaiting adviser confirmation");

  // IMP-191: the ESI upload, the ESIC template's six columns under one heading row and nothing else.
  const [esiFile] = await Promise.all([
    pay.waitForEvent("download"),
    runs.getByRole("button", { name: new RegExp(`^ESI upload for ${regular.source.slice(1)}`) }).first().click(),
  ]);
  expect(esiFile.suggestedFilename()).toMatch(/^ESI_upload_\d{4}-\d{2}_VERIFY-BEFORE-FILING\.csv$/);
  const esiText = await readFile((await esiFile.path()) ?? "", "utf8");
  expect(esiText.startsWith("IP Number,IP Name,No of Days for which wages paid/payable during the month,Total Monthly Wages,Reason Code for Zero workings days,Last Working Day\r\n")).toBe(true);
  expect(esiText).not.toContain("Verify before filing");
  await expect(main.getByRole("region", { name: "Last file" })).toContainText(/ESI upload saved as ESI_upload_/);
  // The Form 130 Part B/C draft for Kavin.
  const form = main.getByRole("region", { name: "Form 130 Part B/C draft" });
  const employee = form.getByLabel("Employee");
  const kavin = await employee.locator("option", { hasText: "Kavin K" }).getAttribute("value", { timeout: 15_000 });
  await employee.selectOption(kavin ?? "");
  const [pdf] = await Promise.all([pay.waitForEvent("download"), form.getByRole("button", { name: "Draft Form 130" }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/^Form130_PartBC_DRAFT_\d{4}-\d{2}_[A-Z]{3}-000901_VERIFY-BEFORE-FILING\.pdf$/);
  expect((await readFile((await pdf.path()) ?? "")).subarray(0, 5).toString()).toBe("%PDF-");

  // The settings: the other rounding, saved as a new version.
  await pay.goto("/payroll/settings/statutory-outputs");
  await expect(main.getByRole("radio", { name: /Round half days up/ })).toBeVisible({ timeout: 15_000 });
  const up = main.getByRole("radio", { name: /Round half days up/ });
  await ((await up.isChecked()) ? main.getByRole("radio", { name: /Round half days down/ }) : up).check();
  await main.getByRole("button", { name: "Save", exact: true }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(pay.getByRole("status").filter({ hasText: "Statutory output settings saved" })).toBeVisible({ timeout: 15_000 });
});
