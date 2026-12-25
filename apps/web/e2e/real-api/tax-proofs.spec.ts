import { expect, test, type Browser, type Page } from "@playwright/test";

// Tax proofs against the real API (TAX-002; IMP-137, IMP-138): Tara declares PPF under the old
// regime and submits her declaration; on the Proofs tab she uploads a proof of her PPF (an 80C item,
// Z-21f) and submits it;
// Pooja Payroll asks her for more; Tara submits again with a lower amount and another file; Pooja
// opens the documents, downloads the file and verifies the lower of the proof and the declared
// amount; Tara sees it verified. The uploads go through the web origin to the local storage
// adapter, the type check and the fake malware scan. Each browser project works in its own
// company (apitest.SeedBrowser: tara@ from seedBrowserHelpdesk, pay@ from seedBrowserPayroll, who
// has payroll.salary.manage and no employee record). Provisional rules (BR-TAX-001, BR-TAX-002);
// fictional data only. Not covered here: the recomputed run's TDS (the run journey owns runs).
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

const samplePdf = (title: string) =>
  Buffer.from(`%PDF-1.4\n% Fictional sample data: ${title}\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`);

test("Tara proves her 80C, payroll asks for more, then verifies it", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const domain = company(info.project.name);
  const run = Date.now().toString(36);
  const tara = await as(browser, `tara@${domain}`);
  const tm = tara.getByRole("main");

  // Her declaration: old regime, PPF ₹50,000, submitted to payroll.
  await tara.goto("/me/payroll?tab=decl");
  await tm.getByRole("radio", { name: /Old regime/ }).click({ timeout: 15_000 });
  await tm.getByLabel("Public Provident Fund (PPF) amount").fill("50000");
  await tm.getByRole("button", { name: "Save declaration" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(tara.getByRole("status").filter({ hasText: "Declaration saved" })).toBeVisible();
  await tm.getByRole("button", { name: "Submit to payroll" }).click();
  await expect(tara.getByRole("status").filter({ hasText: "Submitted to payroll" })).toBeVisible();

  // The Proofs tab: 80C is declared and not submitted; she uploads and submits ₹50,000.
  await tm.getByRole("navigation", { name: "My payroll" }).getByRole("link", { name: "Proofs" }).click();
  const c80 = tm.getByRole("article", { name: "80C · Public Provident Fund (PPF)" });
  await expect(c80.getByText("Not submitted")).toBeVisible({ timeout: 15_000 });
  await c80.getByLabel("Proof amount for 80C · Public Provident Fund (PPF)").fill("50000");
  const first = `ppf-passbook-${run}.pdf`;
  await c80.getByLabel(/Upload documents/).setInputFiles({ name: first, mimeType: "application/pdf", buffer: samplePdf("PPF passbook") });
  await expect(c80.getByText("Ready to submit", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await c80.getByRole("button", { name: "Submit proof" }).click();
  await expect(tara.getByRole("status").filter({ hasText: "Proof submitted" }).first()).toBeVisible({ timeout: 15_000 });
  await expect(c80.getByText("Under review")).toBeVisible();

  // Pooja finds it to review and asks for more.
  const pay = await as(browser, `pay@${domain}`);
  const pm = pay.getByRole("main");
  await pay.goto("/payroll/proofs");
  await pm.getByRole("button", { name: "Review Tara T 80C · Public Provident Fund (PPF)" }).click({ timeout: 15_000 });
  let sheet = pay.getByRole("dialog", { name: "80C · Public Provident Fund (PPF)" });
  await expect(sheet.getByText("Submitted ₹50,000 · round 1")).toBeVisible({ timeout: 15_000 });
  await sheet.getByRole("button", { name: "Ask for info" }).click();
  const ask = pay.getByRole("dialog", { name: "Ask Tara T for more" });
  await ask.getByLabel("What is missing").fill("The passbook page with the April deposit is missing.");
  await ask.getByRole("button", { name: "Send" }).click();
  await expect(pay.getByRole("status").filter({ hasText: "Asked Tara for more documents" })).toBeVisible({ timeout: 15_000 });

  // Z-21g: Tara is told in her notifications; the title never carries the reason.
  await tara.goto("/notifications");
  await expect(tara.getByRole("tabpanel").getByText("Payroll asked for more on a tax proof you submitted").first()).toBeVisible({ timeout: 15_000 });
  await tara.goBack();

  // Tara reads the note and submits again: ₹48,000 with another file.
  await tara.reload();
  await expect(c80.getByText("The passbook page with the April deposit is missing.")).toBeVisible({ timeout: 15_000 });
  await c80.getByLabel("Proof amount for 80C · Public Provident Fund (PPF)").fill("48000");
  const second = `ppf-passbook-april-${run}.pdf`;
  await c80.getByLabel(/Upload documents/).setInputFiles({ name: second, mimeType: "application/pdf", buffer: samplePdf("PPF passbook, April") });
  await expect(c80.getByText("Ready to submit", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await c80.getByRole("button", { name: "Submit again" }).click();
  await expect(tara.getByRole("status").filter({ hasText: "Proof submitted" }).first()).toBeVisible({ timeout: 15_000 });

  // Pooja checks the new round's file and verifies the lower of the proof and the declared amount.
  await pay.reload();
  await pm.getByRole("button", { name: "Review Tara T 80C · Public Provident Fund (PPF)" }).click({ timeout: 15_000 });
  sheet = pay.getByRole("dialog", { name: "80C · Public Provident Fund (PPF)" });
  await expect(sheet.getByText("Submitted again ₹48,000 · round 2")).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByText("Proof is lower than declared")).toBeVisible();
  await sheet.getByRole("tab", { name: "Documents" }).click();
  await expect(sheet.getByText(first)).toBeVisible();
  const download = pay.waitForEvent("download");
  await sheet.getByRole("button", { name: `Download ${second}` }).click();
  expect((await download).suggestedFilename()).toContain("ppf-passbook-april");
  await sheet.getByRole("button", { name: "Verify ₹48,000" }).click();
  await expect(pay.getByRole("status").filter({ hasText: "Verified ₹48,000" })).toBeVisible({ timeout: 15_000 });

  // Tara sees it verified; the form is gone.
  await tara.reload();
  await expect(c80.getByText("Verified. Ask payroll to undo it if you need to change it.")).toBeVisible({ timeout: 15_000 });
  await expect(c80).toContainText("₹48,000");
  await expect(c80.getByLabel("Proof amount for 80C · Public Provident Fund (PPF)")).toHaveCount(0);
});
