import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Full-and-final settlements (HR-011; IMP-125, IMP-126b; Exits.dc.html L2349-2351, L2367) at every
// size and theme: payroll's Settlements tab beside the runs (the exits ready to settle, the longest
// name, overdue due dates, a receivable), the start form and its checks, a settlement awaiting
// approval with a gratuity review, an approved one with crore amounts, and the exit sheet's Full &
// final tab with the letters. Layout and accessibility over e2e/mock-api.mjs data; behaviour is
// covered by the component tests and the real-API journey (e2e/real-api/settlements.spec.ts).
const EVIDENCE = "../../.project/implementation/evidence/settlements";
const LONG = "Venkatanarasimharajuvaripeta Subramaniam Ramachandran Iyengar";
const ZOE_RUN = "01937000-0000-7000-8000-0000000f3206";
const LALITHA_RUN = "01937000-0000-7000-8000-0000000f3207";
const ZOE_EXIT = "01937000-0000-7000-8000-0000000f1206";
const LALITHA_EXIT = "01937000-0000-7000-8000-0000000f1207";

test("payroll's settlements beside the runs", async ({ page }, info) => {
  test.setTimeout(120_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/settlements");
  const main = page.getByRole("main");
  const tabs = main.getByRole("navigation", { name: "Payroll runs" });
  await expect(tabs.getByRole("link", { name: "Settlements" })).toHaveAttribute("aria-current", "page", { timeout: 15_000 });
  const ready = main.getByRole("table", { name: "Ready to settle" });
  await expect(ready).toContainText(LONG, { timeout: 15_000 });
  const list = main.getByRole("table", { name: "Settlements" });
  await expect(list.getByRole("link", { name: "Zoë D'Souza-Fernandes" })).toBeVisible();
  await expect(list).toContainText("₹1,00,00,000");
  await expect(list).toContainText("Overdue");
  await expect(list).toContainText("₹11,532.50");
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").locator('a[href="/payroll"]').first()).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-list.png`, fullPage: true });

  // The start form: notice pay in lieu on a termination, and the checks from the keyboard.
  await ready.getByRole("button", { name: `Start settlement for ${LONG}` }).click();
  const form = page.getByRole("dialog", { name: `Start the settlement for ${LONG}` });
  await expect(form.getByLabel(/^Notice pay in lieu/)).toBeVisible();
  await form.getByLabel("Pay date").fill("");
  await form.getByLabel(/^Earned leave to encash/).fill("abc");
  await form.getByRole("button", { name: "Start and compute" }).click();
  await expect(form.getByText("Choose the pay date.")).toBeVisible();
  await expect(form.getByLabel("Pay date")).toBeFocused();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-start-form.png` });
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();

  // The runs tab is one click away.
  await tabs.getByRole("link", { name: "Runs" }).click();
  await expect(main.getByRole("link", { name: "November 2026", exact: true })).toBeVisible({ timeout: 15_000 });
});

test("a settlement awaiting approval, and an approved one", async ({ page }, info) => {
  test.setTimeout(120_000);
  await signInAs(page, "e2e-payroll");
  await page.goto(`/payroll/settlements/${ZOE_RUN}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Settlement · Zoë D'Souza-Fernandes" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("Gratuity needs a review")).toBeVisible();
  await expect(main.getByRole("region", { name: "Settlement", exact: true })).toContainText("−₹14,000");
  await expect(main.getByRole("button", { name: "Approve" })).toBeEnabled();
  await expect(main.getByRole("button", { name: "Statement (PDF)" })).toBeDisabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-awaiting.png`, fullPage: true });
  await main.getByRole("button", { name: "Compute again" }).click();
  const compute = page.getByRole("dialog", { name: "Compute the settlement again" });
  await expect(compute.getByLabel(/^Earned leave to encash/)).toHaveValue("4.5");
  await expectClean(page);
  await page.keyboard.press("Escape");

  await page.goto(`/payroll/settlements/${LALITHA_RUN}`);
  await expect(main.getByRole("heading", { level: 1, name: "Settlement · Lalitha S" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Settlement", exact: true })).toContainText("₹1,02,24,140.44");
  await expect(main.getByRole("region", { name: "Due dates" })).toContainText("Overdue");
  await expect(main.getByRole("button", { name: "Mark paid" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Bank advice (CSV download)" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Statement (PDF)" })).toBeEnabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-approved.png`, fullPage: true });
});

test("the exit sheet's Full & final tab", async ({ page }, info) => {
  test.setTimeout(120_000);
  await signInAs(page, "e2e-exits");
  await page.goto(`/hr/exits?exit=${ZOE_EXIT}`);
  const sheet = page.getByRole("dialog", { name: "Zoë D'Souza-Fernandes" });
  await sheet.getByRole("tab", { name: "Full & final" }).click({ timeout: 15_000 });
  const box = sheet.getByRole("region", { name: "Settlement" });
  await expect(box).toContainText("Awaiting approval", { timeout: 15_000 });
  await expect(box).toContainText("Still owed by Zoë D'Souza-Fernandes");
  await expect(sheet.getByRole("region", { name: "Letters" }).getByRole("button", { name: "Relieving letter (PDF)" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-exit-tab.png` });

  await page.goto(`/hr/exits?exit=${LALITHA_EXIT}`);
  const done = page.getByRole("dialog", { name: "Lalitha S" });
  await done.getByRole("tab", { name: "Full & final" }).click({ timeout: 15_000 });
  await expect(done.getByRole("region", { name: "Settlement" })).toContainText("₹1,00,00,000", { timeout: 15_000 });
  await expect(done.getByRole("button", { name: "Statement (PDF)" })).toBeEnabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-exit-tab-approved.png` });

  // No settlement yet: who acts next.
  await page.goto("/hr/exits?exit=01937000-0000-7000-8000-0000000f1201");
  const kavya = page.getByRole("dialog", { name: "Kavya Iyer" });
  await kavya.getByRole("tab", { name: "Full & final" }).click({ timeout: 15_000 });
  await expect(kavya.getByText("No settlement yet")).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
});
