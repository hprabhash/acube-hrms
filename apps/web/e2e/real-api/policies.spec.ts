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

// D-66, D-67: the HTML handbook from end to end. Polly writes two chapters as a draft, the second
// marked changed, and publishes them; Devi's reader opens at the changed chapter (which records it
// as read), she reads the other, acknowledges, and downloads the version's PDF drawn from the
// chapters. The lock before the changed chapter is read is the reader's unit tests' and the API's.
test("HR writes a handbook as chapters, Devi reads the changed one, acknowledges it and downloads the PDF", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const c = company(info.project.name);
  const title = `Handbook ${Date.now().toString(36)}`;

  const hr = await as(browser, c.hr);
  const hm = hr.getByRole("main");
  await hr.goto("/hr/policies");
  await hm.getByRole("button", { name: "Add document" }).click({ timeout: 15_000 });
  const add = hr.getByRole("dialog", { name: "Add a policy document" });
  await add.getByLabel("Title").fill(title);
  await add.getByRole("button", { name: "Add document" }).click();
  const detail = hm.getByRole("region", { name: title });
  await detail.getByRole("tab", { name: /Draft/ }).click({ timeout: 15_000 });
  await detail.getByRole("button", { name: "Start blank" }).click();
  await detail.getByLabel("Chapter title").fill("Welcome");
  await detail.getByLabel("Text").fill("## Who we are\nA fictional company for testing.\n\n- Be kind\n- Be on time");
  // A new chapter starts marked changed; Welcome is not, so only Leave must be read first.
  await detail.getByLabel("Changed in this version").uncheck();
  await detail.getByRole("button", { name: "Add chapter" }).click();
  await detail.getByLabel("Chapter title").fill("Leave");
  await detail.getByLabel("Text").fill("Ask your manager **before** you take leave.\n\n| Kind | Days |\n| Casual | 12 |");
  await expect(detail.getByLabel("Changed in this version")).toBeChecked();
  await detail.getByLabel("What changed in this chapter").fill("Casual leave is now 12 days.");
  await expect(detail.getByRole("list", { name: "Draft chapters" }).getByRole("listitem")).toHaveCount(2);
  await detail.getByRole("button", { name: "Save draft" }).click();
  await expect(detail.getByRole("status").filter({ hasText: /^Saved / })).toBeVisible({ timeout: 15_000 });
  await detail.getByRole("button", { name: "Publish…" }).click();
  const pub = hr.getByRole("dialog", { name: "Publish version 1" });
  await expect(pub).toContainText("Publishes the draft's 2 chapters, 1 marked as");
  await pub.getByRole("button", { name: "Publish" }).click();
  await expect(hr.getByRole("status").filter({ hasText: /Version 1 is published\./ })).toBeVisible({ timeout: 30_000 }); // a toast (D-68)

  const devi = await as(browser, c.employee);
  const dm = devi.getByRole("main");
  await devi.goto("/policies");
  const card = dm.getByRole("listitem").filter({ hasText: title });
  await card.getByRole("button", { name: `Read and acknowledge: ${title}` }).click({ timeout: 15_000 });
  // The reader opens at the changed chapter not yet read, drawn from its markup.
  await expect(dm.getByRole("heading", { name: "Leave", exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(dm.getByRole("table")).toContainText("Casual");
  await expect(dm.getByText("Casual leave is now 12 days.")).toBeVisible();
  await dm.getByRole("button", { name: "Previous chapter: Welcome" }).click();
  await expect(dm.getByRole("heading", { name: "Who we are" })).toBeVisible();
  // Once the changed chapter is recorded as read, the acknowledgement is open.
  const agree = dm.getByLabel(`I have read and understood version 1 of ${title}.`);
  await expect(agree).toBeEnabled({ timeout: 15_000 });
  await agree.check();
  await dm.getByRole("button", { name: "Acknowledge" }).click();
  await expect(dm.getByText(/You acknowledged version 1/)).toBeVisible({ timeout: 15_000 });
  // The PDF is drawn from the chapters by the API.
  const [pdf] = await Promise.all([devi.waitForEvent("download", { timeout: 30_000 }), dm.getByRole("button", { name: "Download PDF" }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  const bytes = await (await import("node:fs/promises")).readFile((await pdf.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");

  await devi.context().close();
  await hr.context().close();
});
