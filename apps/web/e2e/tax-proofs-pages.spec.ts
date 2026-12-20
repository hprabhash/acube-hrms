import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Tax proofs (TAX-002; IMP-137, IMP-138; Payslips.dc.html tab "proof", ProofVerification.dc.html)
// at every size and theme: the employee's Proofs tab with every state (under review with a long
// file name, needs info with a long note, verified at a lower amount, rejected, not submitted,
// not declared) and the open upload form; payroll's queue with the longest name, crore amounts,
// a row without a branch, the verification sheet, its documents, the lower-amount dialog and the
// payroll user's own proof; and no access for an employee. Layout and accessibility over
// e2e/mock-api.mjs data; behaviour is covered by the component tests and the real-API journey
// (e2e/real-api/tax-proofs.spec.ts).
const EVIDENCE = "../../.project/implementation/evidence/tax-proofs";
const LONG = "Venkatanarasimharajuvaripeta Subramaniam Ramachandran Iyengar";

test("my proofs", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/payroll?tab=proofs");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Upload proofs for what you declared" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("navigation", { name: "My payroll" }).getByRole("link", { name: "Proofs" })).toHaveAttribute("aria-current", "page");
  await expect(main.getByRole("img", { name: "2 of 5 submitted" })).toBeVisible();
  await expect(main.getByRole("article", { name: "House rent (HRA)" })).toContainText("landlord's PAN");
  await expect(main.getByRole("article", { name: "Home loan interest" })).toContainText("₹1,80,000");
  await expect(main.getByRole("region", { name: "Other sections" })).toContainText("80DDB");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-mine.png`, fullPage: true });

  const c80 = main.getByRole("article", { name: "80C · Mutual funds (ELSS)" });
  await c80.getByRole("button", { name: "Replace proof" }).click();
  await expect(c80.getByLabel("Proof amount for 80C · Mutual funds (ELSS)")).toHaveValue("150000");
  await expect(c80.getByRole("button", { name: "Submit again" })).toBeDisabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-mine-replace.png`, fullPage: true });
});

test("payroll's proof verification", async ({ page }, info) => {
  test.setTimeout(120_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/proofs");
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "Proofs" });
  await expect(table).toContainText(LONG, { timeout: 15_000 });
  await expect(table).toContainText("₹1,25,00,000");
  await expect(main.getByRole("radio", { name: "To review 5" })).toHaveAttribute("aria-checked", "true");
  // Z-21g: the design's header actions, with the last reminder.
  await expect(main.getByText("Last reminder 12 Dec 2026 · 24 people")).toBeVisible();
  await expect(main.getByRole("button", { name: "Send reminders" })).toBeEnabled();
  await expect(main.getByRole("button", { name: "Push to payroll" })).toBeEnabled();
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").getByRole("link", { name: "Proof verification" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-queue.png`, fullPage: true });

  await main.getByRole("radio", { name: "All 7" }).click();
  await expect(table).toContainText("Vikram Iyer");
  await expectClean(page);

  await main.getByRole("button", { name: "Review Farhan Ahmed House rent (HRA)" }).click();
  let sheet = page.getByRole("dialog", { name: "House rent (HRA)" });
  await expect(sheet.getByText("Rental agreement is missing.", { exact: false }).first()).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Verify ₹1,80,000" })).toBeVisible();
  // Z-21e: the landlord's Form 124 particulars, the PAN masked.
  await expect(sheet.getByRole("region", { name: "Landlord (Form 124)" })).toContainText("•••••4321K");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-sheet.png`, fullPage: true });
  await sheet.getByRole("tab", { name: "Documents" }).click();
  await expect(sheet.getByText("Rent receipts April to June.pdf")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-sheet-documents.png`, fullPage: true });
  await sheet.getByRole("button", { name: "Verify a lower amount" }).click();
  const lower = page.getByRole("dialog", { name: "Verify a lower amount" });
  await lower.getByLabel("Verified amount (₹)").fill("150000");
  await lower.getByRole("button", { name: "Verify" }).click();
  await expect(lower.getByText("Give a reason, in 3 to 500 characters.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-lower.png`, fullPage: true });
  await lower.getByRole("button", { name: "Cancel" }).click();

  await main.getByRole("button", { name: "Review Lakshmi Sundaram House rent (HRA)" }).click();
  sheet = page.getByRole("dialog", { name: "House rent (HRA)" });
  await expect(sheet.getByText("This is your own proof. Another payroll manager decides it.")).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^Verify/ })).toHaveCount(0);
  await expectClean(page);
});

test("an employee has no proof verification", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/payroll/proofs");
  await expect(page.getByRole("heading", { name: "You don't have access to tax proofs" })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
});
