import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { pdfText } from "./pdf-text";

// Payroll end to end against the real API (PAY-002..008, IMP-086): the payroll person saves
// the settings with provident fund on, adds Basic (PF wages) and a special allowance, builds a
// structure (Basic 50% of CTC, the rest as the allowance) and records Kavin's salary; opens
// this month's run and computes it. A separate checker approves and locks it; the payroll person marks it paid; Kavin then sees the payslip.
// Each browser project works in its own company (apitest.SeedBrowser, seedBrowserPayroll).
// Statutory values are provisional defaults; synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) => (project.startsWith("desktop") ? "tenant-a.example" : "tenant-b.example");

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
}

async function as(browser: Browser, identifier: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, identifier);
  return page;
}

async function addComponent(page: Page, code: string, name: string, pfWages: "wages" | "excluded") {
  await page.getByRole("button", { name: "Add component" }).click();
  const d = page.getByRole("dialog", { name: "Add a salary component" });
  await d.getByLabel("Code", { exact: true }).fill(code);
  await d.getByLabel("Name", { exact: true }).fill(name);
  await d.getByLabel("PF wages").selectOption(pfWages);
  await d.getByRole("button", { name: "Add component" }).click();
  await expect(d).toBeHidden();
  await expect(page.getByRole("table", { name: "Salary components" })).toContainText(name);
}

test("payroll is set up, run, approved by someone else, paid and read as a payslip", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const domain = company(info.project.name);

  // Settings: provident fund on; everything else stays at the provisional defaults.
  const pay = await as(browser, `pay@${domain}`);
  await pay.goto("/payroll/settings");
  const main = pay.getByRole("main");
  await expect(main.getByText(/nothing is saved yet/)).toBeVisible({ timeout: 15_000 });
  await main.getByLabel("Deduct provident fund (EPF)").check();
  await main.getByRole("button", { name: "Save settings" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(pay.getByRole("status").filter({ hasText: "Settings saved" })).toBeVisible();
  await addComponent(pay, "BASIC", "Basic", "wages");
  await addComponent(pay, "SPECIAL", "Special allowance", "excluded");

  // A structure: Basic is half the CTC, the special allowance takes the rest.
  await pay.goto("/payroll/salary");
  await main.getByRole("button", { name: "New structure" }).click({ timeout: 15_000 });
  const s = pay.getByRole("dialog", { name: "New salary structure" });
  await s.getByLabel("Name", { exact: true }).fill("Standard staff");
  await s.getByLabel("Component 1").selectOption({ label: "Basic" });
  await s.getByLabel("Rule 1").selectOption("percent_ctc");
  await s.getByLabel("Value 1").fill("50");
  await s.getByRole("button", { name: "Add line" }).click();
  await s.getByLabel("Component 2").selectOption({ label: "Special allowance" });
  await s.getByLabel("Rule 2").selectOption("balance");
  await s.getByRole("button", { name: "Save structure" }).click();
  await expect(s).toBeHidden();
  await expect(main.getByRole("table", { name: "Standard staff: components" })).toContainText("Special allowance");

  // Kavin's salary: ₹12,00,000 a year from his joining date, so Basic (₹50,000 a month) is
  // above the PF wage ceiling and the payslip shows the ceiling applied.
  await main.getByRole("tab", { name: "Employees" }).click();
  await main.getByRole("button", { name: "Revise the salary of Kavin K" }).click({ timeout: 15_000 });
  const r = pay.getByRole("dialog", { name: "Salary revision for Kavin K" });
  await r.getByLabel("Structure").selectOption({ label: "Standard staff" });
  await r.getByLabel("Annual CTC (₹)").fill("1200000");
  await r.getByLabel("Reason (shown in the audit log)").fill("Joining salary");
  await r.getByRole("button", { name: "Save revision" }).click();
  await expect(r).toBeHidden();
  await expect(main.getByRole("table", { name: "Employees' salaries" }).getByRole("row", { name: /Kavin K/ })).toContainText("₹12,00,000");
  // Nila: ₹6,00,000 a year, so Basic ₹25,000 a month.
  await main.getByRole("button", { name: "Revise the salary of Nila K" }).click();
  const n = pay.getByRole("dialog", { name: "Salary revision for Nila K" });
  await n.getByLabel("Structure").selectOption({ label: "Standard staff" });
  await n.getByLabel("Annual CTC (₹)").fill("600000");
  await n.getByLabel("Reason (shown in the audit log)").fill("Joining salary");
  await n.getByRole("button", { name: "Save revision" }).click();
  await expect(n).toBeHidden();

  // This month's run, opened and computed by the payroll person.
  await pay.goto("/payroll");
  await main.getByRole("button", { name: "Open a run" }).click({ timeout: 15_000 });
  await pay.getByRole("dialog").getByRole("button", { name: "Open run" }).click();
  await expect(pay).toHaveURL(/\/payroll\/runs\//, { timeout: 15_000 });
  const runUrl = pay.url();
  await main.getByRole("button", { name: "Compute" }).click({ timeout: 15_000 });
  await expect(pay.getByRole("status", { name: "Run computed" }).filter({ hasText: "Computed. Review the problems and changes before approval." })).toBeVisible({ timeout: 30_000 });
  await expect(main.getByRole("region", { name: "Run totals" })).toContainText("₹1,50,000");
  // Nila's salary is held this month (IMP-090): computed and taxed, but not paid.
  await main.getByRole("tab", { name: /This month's changes/ }).click();
  await main.getByRole("button", { name: /^On hold/ }).click();
  await main.getByRole("button", { name: "Hold a salary" }).click();
  const h = pay.getByRole("dialog", { name: "Hold a salary" });
  const nila = (await h.getByRole("option", { name: /^Nila K/ }).textContent()) ?? "";
  await h.getByLabel("Employee").selectOption({ label: nila });
  await h.getByLabel("Reason").fill("Documents pending");
  await h.getByRole("button", { name: "Save" }).click();
  await expect(h).toBeHidden();
  await main.getByRole("button", { name: /^Compute/ }).click();
  await expect(pay.getByRole("status", { name: "Run computed" }).filter({ hasText: "Computed. Review the problems and changes before approval." })).toBeVisible({ timeout: 30_000 });
  await expect(main.getByRole("region", { name: "Run totals" })).toContainText("1 on hold");
  // No approve button for the payroll person (who holds no approve code); the checker below
  // sees it, so its absence here is about who is looking. (That the
  // person who computed can never approve, even with it, is TestPayrollRunLifecycle's check.)
  await expect(main.getByRole("button", { name: /Approve and lock/ })).toHaveCount(0);

  // The checker approves and locks the month.
  const chk = await as(browser, `chk@${domain}`);
  await chk.goto(runUrl);
  const cm = chk.getByRole("main");
  await cm.getByRole("button", { name: /Approve and lock/ }).click({ timeout: 15_000 });
  await chk.getByRole("dialog").getByRole("button", { name: "Approve and lock" }).click();
  await expect(chk.getByRole("status", { name: "Run approved" }).filter({ hasText: "Approved. The month is locked." })).toBeVisible();

  // Unlocking (IMP-098): the payroll person asks with a reason, the checker approves, and the
  // month is computed and approved again.
  await pay.reload();
  await main.getByRole("button", { name: "Request unlock" }).click({ timeout: 15_000 });
  const askDialog = pay.getByRole("dialog", { name: /Ask to unlock/ });
  await askDialog.getByLabel("Reason").fill("Bonus entered twice");
  await askDialog.getByRole("button", { name: "Request unlock" }).click();
  await expect(main.getByRole("region", { name: "Unlock request" })).toContainText("You asked to unlock this run");
  await chk.reload();
  await cm.getByRole("region", { name: "Unlock request" }).getByRole("button", { name: "Approve unlock" }).click({ timeout: 15_000 });
  await chk.getByRole("dialog").getByRole("button", { name: "Unlock run" }).click();
  await expect(chk.getByRole("status", { name: "Run unlocked" }).filter({ hasText: "Unlocked. The run is open for changes: compute it again, then approve." })).toBeVisible();
  await pay.reload();
  await main.getByRole("button", { name: /^Compute/ }).click({ timeout: 15_000 });
  await expect(pay.getByRole("status", { name: "Run computed" }).filter({ hasText: "Computed. Review the problems and changes before approval." })).toBeVisible({ timeout: 30_000 });
  await chk.reload();
  await cm.getByRole("button", { name: /Approve and lock/ }).click({ timeout: 15_000 });
  await chk.getByRole("dialog").getByRole("button", { name: "Approve and lock" }).click();
  await expect(chk.getByRole("status", { name: "Run approved" }).filter({ hasText: "Approved. The month is locked." })).toBeVisible();

  // The payroll person marks it paid.
  await pay.reload();
  await main.getByRole("button", { name: "Mark paid" }).click({ timeout: 15_000 });
  await pay.getByRole("dialog").getByRole("button", { name: "Mark paid" }).click();
  await expect(pay.getByRole("status", { name: "Run marked paid" }).filter({ hasText: "Marked paid. Employees can now see their payslips." })).toBeVisible();

  // The salary register (PAY-010): a CSV whose total row equals the run's.
  const [file] = await Promise.all([pay.waitForEvent("download"), main.getByRole("button", { name: "Register (CSV download)" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^payroll-register-\d{4}-\d{2}\.csv$/);
  // The API made it, a private export file of Pooja's (D-08, Z-09b3b).
  await expect(pay.getByRole("status").getByText(/^Register saved as payroll-register-\d{4}-\d{2}\.csv: 3 rows\. Only you can download it; it is deleted after 24 hours\.$/)).toBeVisible();
  const csv = await readFile((await file.path()) ?? "", "utf8");
  const rows = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
  expect(rows[0]).toMatch(/^Employee code,Employee,Branch,Paid days,Loss-of-pay days,Basic,Special allowance,Gross earnings,/);
  expect(rows[1]).toMatch(/^[A-Z]{3}-000901,Kavin K,.*,50000\.00,50000\.00,100000\.00,3000\.00,/);
  expect(rows[2]).toMatch(/^[A-Z]{3}-000902,Nila K,.*,25000\.00,25000\.00,50000\.00,3000\.00,/);
  expect(rows[3]).toMatch(/^Total \(2 employees\),,,,,75000\.00,75000\.00,150000\.00,6000\.00,/);
  expect(rows).toHaveLength(4);

  // The journal (PAY-011): one balanced entry; the salary cost is the register's.
  const [jfile] = await Promise.all([pay.waitForEvent("download"), main.getByRole("button", { name: "Journal (CSV download)" }).click()]);
  expect(jfile.suggestedFilename()).toMatch(/^payroll-journal-\d{4}-\d{2}\.csv$/);
  const journal = (await readFile((await jfile.path()) ?? "", "utf8")).replace(/^\uFEFF/, "").trimEnd().split("\r\n");
  expect(journal[0]).toBe("Date,Voucher,Ledger,Debit,Credit,Narration");
  expect(journal.some((r) => /,Salaries and wages: Basic,75000\.00,,/.test(r))).toBe(true);
  expect(journal.some((r) => /,Net salaries payable,,\d+\.\d{2},/.test(r))).toBe(true);
  const [, , , debit, credit] = (journal.at(-1) ?? "").split(",");
  expect(journal.at(-1)).toMatch(/^,,Total,/);
  expect(debit).toBe(credit);

  // The bank advice (PAY-011, Q-28): Kavin's net pay to his full account number, not Nila's,
  // which is held; exporting again repeats the same batch.
  const bankButton = main.getByRole("button", { name: "Bank advice (CSV download)" });
  const [bfile] = await Promise.all([pay.waitForEvent("download"), bankButton.click()]);
  expect(bfile.suggestedFilename()).toMatch(/^payroll-bank-advice-\d{4}-\d{2}\.csv$/);
  const bank = (await readFile((await bfile.path()) ?? "", "utf8")).replace(/^\uFEFF/, "").trimEnd().split("\r\n");
  expect(bank[0]).toBe("Batch reference,Payment date,Employee code,Beneficiary name,Account number,IFSC,Amount,Narration");
  expect(bank).toHaveLength(2);
  expect(bank[1]).toMatch(/^SAL-\d{6}-[0-9A-F]{8},\d{4}-\d{2}-\d{2},[A-Z]{3}-000901,Kavin K,50100012344321,HDFC0001234,\d+\.\d{2},Salary /);
  const batch = bank[1]?.split(",")[0] ?? "";
  await expect(pay.getByRole("status").getByText(new RegExp(`Bank advice saved as .*batch ${batch}\\.`))).toBeVisible(); // a toast (D-68)
  const [again] = await Promise.all([pay.waitForEvent("download"), bankButton.click()]);
  const second = (await readFile((await again.path()) ?? "", "utf8")).replace(/^\uFEFF/, "").trimEnd().split("\r\n");
  expect(second).toEqual(bank);

  // The checker releases Nila's held salary (IMP-090); the next export is batch 2, paying
  // only her, to her full account number.
  await chk.goto(runUrl);
  await cm.getByRole("tab", { name: /This month's changes/ }).click({ timeout: 15_000 });
  await cm.getByRole("button", { name: /^On hold/ }).click();
  await cm.getByRole("button", { name: "Release Nila K's salary for payment" }).click();
  const rel = chk.getByRole("dialog", { name: "Release Nila K's salary" });
  await rel.getByLabel("Reason").fill("Documents received");
  await rel.getByRole("button", { name: "Release salary" }).click();
  await expect(chk.getByRole("status", { name: "Salary released" }).filter({ hasText: "Nila K's salary is released. It is paid in the next bank advice batch." })).toBeVisible();
  await pay.reload();
  const [b2] = await Promise.all([pay.waitForEvent("download"), bankButton.click({ timeout: 15_000 })]);
  expect(b2.suggestedFilename()).toMatch(/^payroll-bank-advice-\d{4}-\d{2}-batch-2\.csv$/);
  const batch2 = (await readFile((await b2.path()) ?? "", "utf8")).replace(/^\uFEFF/, "").trimEnd().split("\r\n");
  expect(batch2).toHaveLength(2);
  expect(batch2[1]?.split(",")[0]).not.toBe(batch);
  expect(batch2[1]).toMatch(/^SAL-\d{6}-[0-9A-F]{8},\d{4}-\d{2}-\d{2},[A-Z]{3}-000902,Nila K,50100098761234,HDFC0001234,\d+\.\d{2},Salary /);

  // Payroll reports (PAY-010, IMP-102): the month's cost by department adds up to the
  // register's ₹1,50,000 gross (both people are in Engineering), and the year to date
  // shows Kavin's month.
  await pay.goto("/payroll/reports");
  await expect(main.getByRole("rowheader", { name: /Kavin K/ })).toBeVisible({ timeout: 15_000 });
  await main.getByRole("tab", { name: "Cost by department" }).click();
  await expect(main.getByRole("rowheader", { name: "Engineering" })).toBeVisible({ timeout: 15_000 });
  const [dfile] = await Promise.all([pay.waitForEvent("download"), main.getByRole("button", { name: "Export CSV" }).click()]);
  expect(dfile.suggestedFilename()).toMatch(/^payroll-department-cost-\d{4}-\d{2}\.csv$/);
  const dept = (await readFile((await dfile.path()) ?? "", "utf8")).replace(/^\uFEFF/, "").trimEnd().split("\r\n");
  expect(dept[0]).toBe("Department,Headcount,Gross pay,Employer PF,Other employer contributions,Monthly cost");
  expect(dept[1]).toMatch(/^Engineering,2,150000\.00,/);
  expect(dept.at(-1)).toMatch(/^Total,2,150000\.00,/);
  await main.getByRole("tab", { name: "Year to date" }).click();
  const ytd = main.getByRole("table", { name: /^Year to date: Kavin K/ });
  await expect(ytd).toBeVisible({ timeout: 15_000 });
  await expect(ytd.getByRole("row", { name: /^Basic/ })).toContainText("₹50,000");
  await main.getByRole("tab", { name: "Salary structure" }).click();
  await expect(main.getByRole("rowheader", { name: /Nila K/ })).toBeVisible({ timeout: 15_000 });
  // Gratuity liability (IMP-103): both are recent joiners, so nothing is payable on resignation.
  await main.getByRole("tab", { name: "Gratuity liability" }).click();
  const grat = main.getByRole("region", { name: "Gratuity liability", exact: true });
  await expect(grat.getByRole("rowheader", { name: /Kavin K/ })).toBeVisible({ timeout: 15_000 });
  await expect(grat.getByRole("row", { name: /Kavin K/ })).toContainText("Under 5 years");
  await expect(main.getByText(/Provisional default, not an actuarial valuation/)).toBeVisible();

  // Kavin reads the payslip: ₹1,00,000 gross; employee PF 12% of the provisional ₹25,000
  // wage ceiling from 17 Sep 2026 (PAYROLL_STATUTORY_SOURCES.md §2), not of his ₹50,000
  // Basic; EPS at its ₹2,083 maximum. TDS is not asserted: it depends on the run month.
  const kavin = await as(browser, `kavin@${domain}`);
  await kavin.goto("/me/payroll");
  const km = kavin.getByRole("main");
  await km.getByRole("link", { name: "View payslip" }).click({ timeout: 15_000 });
  await expect(km.getByRole("heading", { name: /^Payslip · / })).toBeVisible({ timeout: 15_000 });
  await expect(km.getByRole("rowheader", { name: "Basic" })).toBeVisible();
  await expect(km).toContainText("Gross earnings₹1,00,000");
  await expect(km).toContainText("Employee provident fund₹3,000");
  await expect(km).toContainText("EPS₹2,083");
  // IMP-100: the same payslip as a PDF.
  const pdfDownload = kavin.waitForEvent("download");
  await km.getByRole("button", { name: "Download PDF" }).click();
  const pdf = await pdfDownload;
  expect(pdf.suggestedFilename()).toMatch(/^Payslip_\d{4}-\d{2}\.pdf$/);
  const pdfBody = await readFile((await pdf.path()) ?? "", "latin1");
  expect(pdfBody.startsWith("%PDF-1.4")).toBe(true);
  // Drawn in embedded Inter (UX-D-011): the amount with the rupee sign, read through the font's map.
  expect(pdfText(pdfBody).split("\n")).toContain("₹1,00,000.00");

  // An off-cycle run (IMP-092), opened from the run's header: a one-time ₹20,000 for Kavin,
  // with no loss of pay and no comparison; approved by the checker, paid, then a payslip of
  // its own name. Its TDS is not asserted: it depends on the run month's projection.
  await pay.goto(runUrl);
  await main.getByRole("button", { name: "Off-cycle", exact: true }).click({ timeout: 15_000 });
  const oc = pay.getByRole("dialog", { name: "Open an off-cycle run" });
  await oc.getByLabel("Name", { exact: true }).fill("Festival bonus");
  await oc.getByRole("button", { name: "Open run" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Festival bonus" })).toBeVisible({ timeout: 15_000 });
  const ocUrl = pay.url();
  await main.getByRole("tab", { name: /One-time pay and holds/ }).click();
  await expect(main.getByRole("button", { name: /^Loss of pay/ })).toHaveCount(0);
  await main.getByRole("button", { name: "Add one-time pay" }).click();
  const v = pay.getByRole("dialog", { name: "Add one-time pay" });
  const kavinOption = (await v.getByRole("option", { name: /^Kavin K/ }).textContent()) ?? "";
  await v.getByLabel("Employee").selectOption({ label: kavinOption });
  await v.getByLabel("Component", { exact: true }).selectOption({ label: "Special allowance (earning)" });
  await v.getByLabel("Amount (₹)").fill("20000");
  await v.getByRole("button", { name: "Save" }).click();
  await expect(v).toBeHidden();
  await main.getByRole("button", { name: "Compute" }).click();
  await expect(pay.getByRole("status", { name: "Run computed" }).filter({ hasText: "Computed. Review the problems and changes before approval." })).toBeVisible({ timeout: 30_000 });
  await expect(main.getByRole("region", { name: "Run totals" })).toContainText("₹20,000");
  await chk.goto(ocUrl);
  await cm.getByRole("button", { name: /Approve and lock/ }).click({ timeout: 15_000 });
  await chk.getByRole("dialog").getByRole("button", { name: "Approve and lock" }).click();
  await expect(chk.getByRole("status", { name: "Run approved" }).filter({ hasText: "Approved. The run is locked." })).toBeVisible();
  await pay.reload();
  await main.getByRole("button", { name: "Mark paid" }).click({ timeout: 15_000 });
  await pay.getByRole("dialog").getByRole("button", { name: "Mark paid" }).click();
  await expect(pay.getByRole("status", { name: "Run marked paid" }).filter({ hasText: "Marked paid. Employees can now see their payslips." })).toBeVisible();
  await pay.goto("/payroll");
  await expect(main.getByRole("link", { name: /^Festival bonus · / })).toBeVisible({ timeout: 15_000 });
  // UX-D-001: the Payslips tab's library lists every paid month, the off-cycle run's included.
  await kavin.goto("/me/payroll?tab=slips");
  await km.getByRole("navigation", { name: "Payslips" }).getByRole("link", { name: /^Festival bonus · / }).click({ timeout: 15_000 });
  await expect(km.getByRole("heading", { name: /^Payslip · Festival bonus · / })).toBeVisible({ timeout: 15_000 });
  await expect(km).toContainText("Gross earnings₹20,000");

  // Tax declarations (TAX-001, TAX-003, IMP-106): Kavin picks the old regime, declares PPF and
  // submits; payroll sees it submitted and changes it with a reason. The estimate is the API's.
  await kavin.goto("/me/payroll?tab=decl");
  await expect(km.getByRole("radio", { name: /Old regime/ })).toContainText("₹", { timeout: 15_000 });
  await km.getByRole("radio", { name: /Old regime/ }).click();
  await km.getByLabel("Public Provident Fund (PPF) amount").fill("50000");
  await km.getByRole("button", { name: "Save declaration" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(kavin.getByRole("status").filter({ hasText: "Declaration saved" })).toBeVisible();
  await km.getByRole("button", { name: "Submit to payroll" }).click();
  await expect(kavin.getByRole("status").filter({ hasText: "Submitted to payroll" })).toBeVisible();
  await expect(km.getByText(/^Submitted \d+ \w+ \d{4}\./)).toBeVisible();

  await pay.goto("/payroll/declarations");
  const kavinRow = main.getByRole("row", { name: /Kavin K/ });
  await expect(kavinRow).toContainText("Submitted", { timeout: 15_000 });
  await expect(kavinRow).toContainText("₹50,000");
  await main.getByRole("button", { name: /^Kavin K.*open declaration$/ }).click();
  const sheet = pay.getByRole("dialog", { name: "Kavin K" });
  await expect(sheet.getByText("Public Provident Fund (PPF)")).toBeVisible({ timeout: 15_000 });
  await sheet.getByRole("button", { name: "Change declaration" }).click();
  await sheet.getByLabel("Public Provident Fund (PPF) amount").fill("60000");
  await sheet.getByLabel("Reason (shown in the audit log)").fill("Proof shows a larger PPF deposit");
  await sheet.getByRole("button", { name: "Save change" }).click();
  await expect(pay.getByRole("status", { name: "Declaration submitted" })).toContainText("Kavin K's declaration changed and submitted.");
  await expect(sheet.getByText("Public Provident Fund (PPF)").locator("..")).toContainText("₹60,000");
  await pay.keyboard.press("Escape");
  await expect(kavinRow).toContainText("₹60,000");

  // The declarations report (IMP-107) reads the submission payroll runs use.
  await pay.goto("/payroll/reports");
  await main.getByRole("tab", { name: "Tax declarations" }).click({ timeout: 15_000 });
  const itd = main.getByRole("region", { name: "Tax declarations", exact: true });
  await expect(itd.getByRole("row", { name: /Kavin K/ })).toContainText("₹60,000", { timeout: 15_000 });

  // Loans (IMP-108, IMP-109): Kavin, paid, asks for an advance; payroll approves it. Personal loans
  // are off by default (IMP-164, owner decision 2026-12-16 item 12), so only advances are offered.
  await kavin.goto("/loans");
  await km.getByRole("region", { name: "What you can borrow" }).getByRole("button", { name: "Request advance" }).click({ timeout: 15_000 });
  const ask = kavin.getByRole("dialog", { name: "Request an advance" });
  await ask.getByLabel(/^Amount/).fill("10000");
  await ask.getByRole("radio", { name: "2 months" }).click();
  await ask.getByLabel(/^Purpose/).fill("Medical expense");
  await expect(ask.getByText(/About ₹5,000 a month for 2 months/)).toBeVisible({ timeout: 15_000 });
  await ask.getByRole("button", { name: "Submit request" }).click();
  await expect(kavin.getByRole("status").filter({ hasText: "Request submitted" })).toBeVisible({ timeout: 15_000 });
  await expect(km.getByRole("table", { name: "Loan history" })).toContainText("Pending");
  await expect(km.getByRole("region", { name: "What you can borrow" })).not.toContainText("Personal loan");
  // Gratuity (IMP-110): Kavin's own, from the API, with an estimate for an exit date.
  await expect(km.getByRole("region", { name: "Your gratuity" })).toContainText("Earned so far");
  const est = km.getByRole("region", { name: "Estimate for an exit date" });
  await est.getByLabel("Exit date").fill("2040-01-01");
  await expect(est.getByText("Estimated gratuity")).toBeVisible({ timeout: 15_000 });
  await expect(est.getByText(/15 ÷ 26 × ₹[\d,]+ wages × \d+ years/)).toBeVisible();
  await pay.goto("/payroll/loans");
  await main.getByRole("button", { name: /^Approve loan for Kavin/ }).click({ timeout: 15_000 });
  await expect(pay.getByRole("status").filter({ hasText: "Loan approved" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Active loans" })).toContainText("Kavin");

  // Reimbursements (IMP-111..113): payroll adds the suggested claim types; Kavin claims client
  // travel from a few days ago; his approver (the organisation administrator, the fallback with
  // no reporting manager) approves it in Team claims; payroll verifies it for the next salary.
  // IMP-166/167 (owner decision 2026-12-16 item 13): the owner's types; above Rs 500 the bill is
  // uploaded (scanned, Kavin's own) with the claim.
  await pay.goto("/payroll/reimbursements");
  await main.getByRole("tab", { name: "Policy" }).click({ timeout: 15_000 });
  await main.getByRole("button", { name: /^Add suggested types/ }).click({ timeout: 15_000 });
  await expect(pay.getByRole("status").filter({ hasText: "Suggested types added" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Business expenses" })).toContainText("Client entertainment");
  await kavin.goto("/reimbursements");
  await km.getByRole("button", { name: "New claim" }).click({ timeout: 15_000 });
  const claimForm = kavin.getByRole("dialog", { name: "New reimbursement claim" });
  await claimForm.getByRole("radio", { name: "Travel", exact: true }).click();
  await expect(claimForm.getByText(/^Goes to .+, then payroll$/)).toBeVisible();
  const spent = new Date(Date.now() - 3 * 86_400_000);
  const spentOn = `${spent.getFullYear()}-${String(spent.getMonth() + 1).padStart(2, "0")}-${String(spent.getDate()).padStart(2, "0")}`;
  await claimForm.getByLabel(/^Expense date/).fill(spentOn);
  await claimForm.getByLabel(/^Amount/).fill("1250");
  await claimForm.getByLabel(/^What was it for\?/).fill("Cab to the client office for the sprint review");
  await claimForm.getByRole("button", { name: "Submit claim" }).click();
  await expect(claimForm.getByText("Upload the bill: a claim above ₹500 needs one.")).toBeVisible();
  await claimForm
    .getByLabel(/Upload the bill \(required\)/)
    .setInputFiles({ name: `cab-receipts-${Date.now()}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% Fictional sample data: cab receipts\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`) });
  await expect(claimForm.getByText("Ready to submit")).toBeVisible({ timeout: 15_000 });
  await claimForm.getByRole("button", { name: "Submit claim" }).click();
  await expect(kavin.getByRole("status").filter({ hasText: "Claim submitted · ₹1,250" })).toBeVisible({ timeout: 15_000 });
  await expect(km.getByRole("table", { name: "Your claims" })).toContainText("Submitted");
  const approverPage = await as(browser, `orgadmin@${domain}`);
  const am = approverPage.getByRole("main");
  await approverPage.goto("/reimbursements");
  await am.getByRole("table", { name: "Team claims" }).getByRole("row", { name: /Kavin K/ }).getByRole("button", { name: /^Approve / }).click({ timeout: 15_000 });
  await expect(approverPage.getByRole("status").filter({ hasText: "approved" })).toBeVisible({ timeout: 15_000 });
  await pay.goto("/payroll/reimbursements");
  await main.getByRole("table", { name: "Claims to verify" }).getByRole("row", { name: /Kavin K/ }).getByRole("button", { name: /^Verify / }).click({ timeout: 15_000 });
  await expect(pay.getByRole("status").filter({ hasText: "verified" })).toBeVisible({ timeout: 15_000 });
  await kavin.goto("/reimbursements");
  await expect(km.getByRole("table", { name: "Your claims" })).toContainText("Verified", { timeout: 15_000 });
});
