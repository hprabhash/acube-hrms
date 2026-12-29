import { expect, test } from "@playwright/test";
import { expectClean, expectInView, signInAs } from "./checks";

// Leave, the approvals inbox, leave policy and an employee's leave at every size and theme
// (07-01, 05-01, 06-03): layout and accessibility over e2e/mock-api.mjs data with worst-case
// names and reasons. Behaviour runs against the real API in e2e/real-api/leave.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s10";

test("my leave", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/leave");
  const main = page.getByRole("main");
  await expect(main.getByRole("list", { name: "Balances for 2026" })).toContainText("Earned leave", { timeout: 15_000 });
  await expect(main.getByRole("table", { name: "My requests" })).toContainText("Release day for the Northwind portal");
  // IMP-420: a phone shows each request's status and actions without scrolling sideways.
  await expectInView(page, main.getByRole("table", { name: "My requests" }).getByRole("cell"));
  // IMP-155: days carried forward and work from home against the monthly cap.
  await expect(main.getByRole("list", { name: "Balances for 2026" })).toContainText("28.5 days carried forward from last year");
  await expect(main.getByRole("region", { name: "Work from home", exact: true })).toContainText("of 6 days");
  // Z-29b (KL-123): the maternity benefits notice, nursing breaks included.
  await expect(main.getByRole("region", { name: "Maternity benefits" })).toContainText("until your child is 15 months old");
  // Z-30b (D-20 (1)): compensatory off, its credit to use and each day worked.
  const co = main.getByRole("region", { name: "Compensatory off", exact: true });
  await expect(co).toContainText("1.5 days to use");
  await expect(co).toContainText("8 h 45 min");
  await expect(co.getByRole("button", { name: "Ask for compensatory off" })).toBeVisible();
  // Z-30a2 (D-20 (2)): the certificate is attached where one is missing, and an attached one opens.
  const requests = main.getByRole("table", { name: "My requests" });
  await expect(requests.getByLabel(/^Attach certificate for /)).toHaveCount(1);
  await expect(requests.getByRole("button", { name: "Open Medical certificate.pdf" })).toBeVisible();
  // Z-92c (D-43): in December, earned leave to encash on request, and the pending ask.
  const enc = main.getByRole("region", { name: "Encash leave" });
  await expect(enc.getByRole("table", { name: "Leave you may encash" })).toContainText("Earned leave");
  await expect(enc.getByRole("button", { name: "Cancel the request for 3 days of Earned leave" })).toBeVisible();
  // LVE-006 (IMP-384): who on the team is away, with a Leave or WFH pill and no leave type.
  const away = main.getByRole("region", { name: /^Who's away (this|next) week$/ });
  await expect(away).toContainText("Meenakshi Sundaram Ramachandran Venkataraghavan");
  await expect(away).toContainText("waiting for approval");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-leave.png`, fullPage: true });
});

test("the approvals inbox", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/team/approvals");
  // The inbox opens on the first tab with something waiting (Timesheets first, UX-C-018).
  await page.getByRole("main").getByRole("button", { name: /^Leave/ }).click({ timeout: 15_000 });
  const list = page.getByRole("list", { name: "Waiting for your decision" });
  await expect(list).toContainText("Meenakshi Sundaram Ramachandran Venkataraghavan", { timeout: 15_000 });
  // The inbox's own items: since Z-30a2 an item may hold its own list of documents.
  await expect(list.locator(":scope > li")).toHaveCount(2);
  // Z-30a1 (D-20 (2), (3)): Meena's request came at short notice and lacks its certificate.
  await expect(list).toContainText("Short notice");
  await expect(list).toContainText("Certificate missing");
  // Z-30a2: the approver opens the attached certificate.
  await expect(list.getByRole("button", { name: "Open Medical certificate.pdf" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-approvals.png`, fullPage: true });
  await list.getByRole("button", { name: /^Reject Meena Krishnan/ }).click();
  await expect(page.getByRole("dialog", { name: "Reject request" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reject.png` });
  await page.keyboard.press("Escape");
  // Z-31b (D-21): bulk approval with one confirmation; Meena's leave lacks its certificate, so only
  // the other request is selectable.
  await expect(list.getByRole("checkbox")).toHaveCount(1);
  await expect(page.getByText("Leave with a missing certificate is decided on its own.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Select all" }).check();
  await page.getByRole("button", { name: "Approve 1 selected" }).click();
  await expect(page.getByRole("dialog", { name: "Approve 1 request" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-bulk-approve.png` });
});

test("leave policy", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/leave");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Leave types" })).toContainText("Compensatory off (retired)", { timeout: 15_000 });
  await expect(main.getByRole("group", { name: "Weekly off days" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-policy.png`, fullPage: true });
});

// IMP-155: Leave › Policy with a value below the law's minimum, the year's close and the WFH request.
test("the leave policy tab", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/leave?tab=policy");
  const main = page.getByRole("main");
  const policy = main.getByRole("region", { name: /Leave policy/ });
  await expect(policy).toContainText("Carry forward up to 45 days; the rest lapses at the year's end.", { timeout: 15_000 });
  // Z-30d (D-20 (5), (6)): advance accrual and joiner proration, both on.
  const accrual = policy.getByRole("group", { name: "Accrual", exact: true });
  await expect(accrual.getByLabel("Leave dated ahead")).toHaveValue("true");
  await expect(accrual.getByLabel("Joiners during the year")).toHaveValue("true");
  await expect(policy).toContainText("Below the minimum of 5 working days (Owner decision 2026-12-16 (item 5))");
  // Z-29a (KL-141; s.64): free maternity care stops the medical bonus payroll pays.
  await expect(policy.getByLabel("Free pre-natal and post-natal care")).toHaveValue("false");
  // Z-92c (D-43): the encashment limit, empty for the days above the carry-forward cap.
  await expect(policy.getByLabel(/Leave an employee may ask to encash in December/)).toHaveValue("");
  await expect(main.getByRole("list", { name: "Closed leave years" })).toContainText("2025: closed under the Karnataka");
  await expectClean(page);
  await page.screenshot({ path: `../../.project/implementation/evidence/imp-155/${info.project.name}-policy-tab.png`, fullPage: true });
});

test("requesting work from home", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/leave");
  await page.getByRole("button", { name: "Request WFH" }).click();
  await expect(page.getByRole("dialog", { name: "Request work from home" })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `../../.project/implementation/evidence/imp-155/${info.project.name}-wfh-dialog.png` });
});

test("leave pages refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/leave");
  await expect(page.getByRole("main")).toContainText("You don't have access to leave policy");
  await page.goto("/team/approvals");
  await expect(page.getByRole("main")).toContainText("You don't have access to approvals");
});

// Z-43d (IMP-355; D-37): the opening balance import, linked from Leave policy, fits at each size.
test("the opening leave balance import page", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/leave");
  await page.getByRole("main").getByRole("link", { name: "Import opening balances" }).click();
  await expect(page).toHaveURL(/\/hr\/leave\/import$/);
  const section = page.getByRole("region", { name: "Import opening balances" });
  await expect(section.getByRole("link", { name: /Download the template/ })).toHaveAttribute("download", "leave-opening-balances-template.csv");
  await expect(section.getByLabel("CSV file")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-leave-opening-import.png`, fullPage: true });
});

// Z-92c (D-43): HR decides requests to encash leave on Leave policy › Encashment requests.
test("encashment requests", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/leave/encashments");
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "Leave encashment requests" });
  await expect(table).toContainText("Asha A", { timeout: 15_000 });
  await expect(table.getByRole("button", { name: "Approve 3 days of Earned leave for Asha A" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Encashment requests" })).toHaveAttribute("aria-current", "page");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-encashment-requests.png`, fullPage: true });
});
