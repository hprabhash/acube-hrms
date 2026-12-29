import { expect, test, type Browser, type Page } from "@playwright/test";

// Employee documents against the real API (IMP-119, IMP-120): Devi uploads her address proof from
// My profile › Documents (pending review); HR (Dina Documents, docs@, an account of her own: IMP-184,
// KL-115) finds her in the directory, opens Documents and verifies it; Devi sees it verified and
// downloads it through a short-lived link. The upload goes through the web origin to the local
// storage adapter, the type check and the fake malware scan. Each browser project works in its own
// company (apitest.SeedBrowser). The file is a tiny generated PDF labelled as fictional sample data;
// its name carries the run.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { employee: "devi@tenant-a.example", hr: "docs@tenant-a.example" }
    : { employee: "devi@tenant-b.example", hr: "docs@tenant-b.example" };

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

test("Devi uploads her address proof, HR verifies it and she downloads it", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const c = company(info.project.name);
  const name = `address-proof-${Date.now().toString(36)}.pdf`;

  // Devi uploads it: pending review.
  const devi = await as(browser, c.employee);
  const dm = devi.getByRole("main");
  await devi.goto("/me/profile/documents");
  await dm.getByRole("button", { name: "Upload document" }).first().click({ timeout: 15_000 });
  const up = devi.getByRole("dialog", { name: "Upload a document" });
  await up.getByLabel("Document type").selectOption({ label: "Address proof" });
  await up.getByLabel(/Choose a file/).setInputFiles({ name, mimeType: "application/pdf", buffer: samplePdf("address proof") });
  await expect(up.getByText(name)).toBeVisible();
  await up.getByRole("button", { name: "Upload" }).click();
  await expect(devi.getByRole("status").filter({ hasText: "Address proof uploaded. HR will review it." })).toBeVisible({ timeout: 20_000 });
  const mine = dm.getByRole("table", { name: "Documents" }).getByRole("row").filter({ hasText: name });
  await expect(mine).toContainText("Pending review");

  // HR verifies it from Devi's record.
  const hr = await as(browser, c.hr);
  const hm = hr.getByRole("main");
  await hr.goto("/hr/employees");
  await hm.getByLabel("Search employees").fill("Devi");
  await hm.getByLabel("Search employees").press("Enter");
  // The table, or the cards under 720px (UX-B-014): both are named Employees. Exact, so "View Devi D" is not matched.
  await hm.getByLabel("Employees", { exact: true }).getByRole("link", { name: "Devi D", exact: true }).click({ timeout: 15_000 });
  await hm.getByRole("tab", { name: "Documents" }).click({ timeout: 15_000 });
  const theirs = hm.getByRole("table", { name: "Documents" }).getByRole("row").filter({ hasText: name });
  await theirs.getByRole("button", { name: "Verify Address proof" }).click({ timeout: 15_000 });
  await expect(hr.getByRole("status").filter({ hasText: "Address proof verified." })).toBeVisible();
  await expect(theirs).toContainText("Verified");

  // Devi sees it verified and downloads it.
  await devi.reload();
  await expect(mine).toContainText("Verified", { timeout: 15_000 });
  const [download] = await Promise.all([devi.waitForEvent("download"), mine.getByRole("button", { name: "Download Address proof" }).click()]);
  expect(download.suggestedFilename()).toBe(name);
});
