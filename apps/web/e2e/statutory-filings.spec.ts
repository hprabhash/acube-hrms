import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Payroll › Statutory filings and Payroll › Settings › Statutory outputs (IMP-179) at every size and
// theme: the "Verify before filing" note, the approved runs with their ECR, ESI upload, ESI register and PT buttons, the
// Form 130 Part B/C draft, and the settings with every format's source; the refusal for people
// without access. Layout and accessibility over e2e/mock-api.mjs data (which answers GET only);
// the files themselves are covered by the component tests and the API's integration tests.
const EVIDENCE = "../../.project/implementation/evidence/statutory-filings";

test("Payroll › Statutory filings", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/statutory");
  const main = page.getByRole("main");
  await expect(main.getByRole("note", { name: "Verify before filing" })).toBeVisible({ timeout: 15_000 });
  const runs = main.getByRole("table", { name: "Approved payroll runs" });
  await expect(runs).toContainText("October 2026");
  await expect(runs).toContainText("Diwali bonus · November 2026");
  await expect(runs.getByRole("button", { name: "ECR for October 2026 (download)" })).toBeEnabled();
  // IMP-191: the ESI upload beside the contribution register.
  await expect(runs.getByRole("button", { name: "ESI upload for October 2026 (download)" })).toBeEnabled();
  await expect(runs.getByRole("button", { name: "ESI contribution register for October 2026 (download)" })).toBeEnabled();
  // Z-28f (KL-157): the LWF register beside the PT register.
  await expect(runs.getByRole("button", { name: "LWF register for October 2026 (download)" })).toBeEnabled();
  await expect(main.getByRole("region", { name: "Form 130 Part B/C draft" }).getByLabel("Employee")).toBeVisible();
  // Z-28e (KL-157): the filing tracker, its due filings and the record of one filed.
  const filings = main.getByRole("table", { name: "Filings" });
  await expect(filings).toContainText("PF (ECR and payment)");
  await expect(filings.getByRole("button", { name: "Mark filed: PF (ECR and payment) for November 2026" })).toBeEnabled();
  await main.getByRole("tab", { name: "Filed" }).click();
  await expect(filings).toContainText("TDS deposit (salary)");
  await expect(filings.getByRole("button", { name: "Change the record of TDS deposit (salary) for October 2026" })).toBeEnabled();
  await main.getByRole("tab", { name: "Due" }).click();
  // UX-D-014 (D-81 (4)): the issued certificates of the year, a column a part.
  const certs = main.getByRole("table", { name: "Form 16 for 2025-26" });
  await expect(certs.getByRole("row", { name: /Asha Rao/ })).toContainText("Issued 10 Jun 2026");
  await expect(certs.getByRole("button", { name: "Replace Part A for Asha Rao" })).toBeEnabled();
  await expect(main.getByText("0 of 2 people have every part issued.")).toBeVisible();
  // UX-D-038 (D-80 (10)): the header's Compliance calendar downloads the tax year's due dates.
  const download = page.waitForEvent("download");
  await main.getByRole("button", { name: "Compliance calendar" }).click();
  expect((await download).suggestedFilename()).toBe("Compliance_calendar_2026-27.ics");
  if (info.project.name.startsWith("desktop"))
    await expect(page.getByRole("navigation").locator('a[href="/payroll/statutory"]')).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-filings.png`, fullPage: true });
});

test("Payroll › Settings › Statutory outputs", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/settings/statutory-outputs");
  const main = page.getByRole("main");
  await expect(main.getByText(/Source: Owner decision 2026-12-16 \(item 25, F5\)/)).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel(/Round half days up/)).toBeChecked();
  // IMP-191: the EPS age limit and the professional tax statement period.
  await expect(main.getByLabel("EPS stops at age")).toHaveValue("58");
  await expect(main.getByLabel("Statement period")).toHaveValue("by_amount");
  await expect(main.getByRole("list", { name: "Formats" })).toContainText("Not verified: the #~# separator");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
});

test("Statutory filings refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/payroll/statutory");
  await expect(page.getByRole("main")).toContainText("You don't have access to statutory filings");
  await page.goto("/payroll/settings/statutory-outputs");
  await expect(page.getByRole("main")).toContainText("You don't have access to statutory output settings");
});