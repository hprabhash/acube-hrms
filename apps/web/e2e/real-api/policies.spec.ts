import { expect, test, type Browser, type Page } from "@playwright/test";

// Policies against the real API (IMP-176, IMP-177; owner decision 2026-12-16 item 27): Polly, who
// manages policies for every branch, adds a document and publishes its first version as a PDF (through
// the local storage adapter, the type check and the fake malware scan); Devi sees it waiting, opens it
// and acknowledges it; Polly sees Devi's acknowledgement. Each browser project works in its own company
// (apitest.SeedBrowser); the title carries the run, so the spec runs again. Fictional sample data only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { employee: "devi@tenant-a.example", hr: "polly@tenant-a.example" }
    : { employee: "devi@tenant-b.example", hr: "polly@tenant-b.example" };

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

const samplePdf = (title: string) =>
  Buffer.from(`%PDF-1.4\n% Fictional sample data: ${title}\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`);

test("HR publishes a policy, Devi acknowledges it and HR sees it", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const c = company(info.project.name);
  const title = `Code of conduct ${Date.now().toString(36)}`;

  // Polly adds the document and publishes version 1.
  const hr = await as(browser, c.hr);
  const hm = hr.getByRole("main");
  await hr.goto("/hr/policies");
  await hm.getByRole("button", { name: "Add document" }).click({ timeout: 15_000 });
  const add = hr.getByRole("dialog", { name: "Add a policy document" });
  await add.getByLabel("Title").fill(title);
  await add.getByRole("button", { name: "Add document" }).click();
  const detail = hm.getByRole("region", { name: title });
  await detail.getByRole("button", { name: "Publish first version" }).click({ timeout: 15_000 });
  const pub = hr.getByRole("dialog", { name: "Publish version 1" });
  await pub.locator('input[type="file"]').setInputFiles({ name: "code-of-conduct.pdf", mimeType: "application/pdf", buffer: samplePdf(title) });
  await pub.getByLabel("What changed (optional)").fill("First edition.");
  await pub.getByRole("button", { name: "Publish" }).click();
  // The outcome is a toast (D-68), outside the page's main region.
  await expect(hr.getByRole("status").filter({ hasText: /Version 1 is published\./ })).toBeVisible({ timeout: 30_000 });
  // D-66: the document opens on its Read tab; who has not acknowledged is the Acknowledgements tab.
  await detail.getByRole("tab", { name: /Acknowledgements/ }).click();
  await expect(detail).toContainText("People who haven't acknowledged");

  // Devi reads it and acknowledges it.
  const devi = await as(browser, c.employee);
  const dm = devi.getByRole("main");
  await devi.goto("/policies");
  const card = dm.getByRole("listitem").filter({ hasText: title });
  await expect(card.getByText("Please acknowledge version 1")).toBeVisible({ timeout: 15_000 });
  await card.getByLabel(`I have read and understood version 1 of ${title}.`).check();
  await card.getByRole("button", { name: "Acknowledge" }).click();
  await expect(card.getByText(/You acknowledged version 1 on/)).toBeVisible({ timeout: 15_000 });

  // Polly sees Devi among those who acknowledged.
  await hr.reload();
  await hm.getByRole("button", { name: new RegExp(title) }).click({ timeout: 15_000 });
  const again = hm.getByRole("region", { name: title });
  await again.getByRole("tab", { name: /Acknowledgements/ }).click({ timeout: 15_000 });
  await again.getByRole("button", { name: "Show everyone" }).click({ timeout: 15_000 });
  await expect(again.getByRole("row").filter({ hasText: "Devi D" })).toContainText("Acknowledged");

  await devi.context().close();
  await hr.context().close();
});
