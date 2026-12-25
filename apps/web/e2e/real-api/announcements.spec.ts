import { expect, test, type Browser, type Page } from "@playwright/test";

// Announcements against the real API (HR-013; IMP-115, IMP-116): HR publishes a pinned post to
// everyone; an employee sees it on the dashboard, opens it from there, which records the read;
// HR's read count rises from 0 to 1. Then HR archives it and undoes that. Each browser project
// works in its own company (apitest.SeedBrowser). Synthetic data only; the tag carries the run.
//
// HR is Nisha News (news@tenant-*.example, announcements.manage), an account of her own
// (apitest.SeedBrowser; IMP-184, KL-115); Devi, the asset journey's employee, reads. One
// sign-in each keeps both identifiers under the sign-in limit across the journeys.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { hr: "news@tenant-a.example", reader: "devi@tenant-a.example" }
    : { hr: "news@tenant-b.example", reader: "devi@tenant-b.example" };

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

test("HR publishes a pinned announcement, an employee reads it and the read count rises", async ({ browser }, info) => {
  test.setTimeout(150_000);
  const c = company(info.project.name);
  const title = `Office closed for maintenance ${Date.now().toString(36).toUpperCase()}`;

  // HR writes it: everyone, pinned, published now.
  const hr = await as(browser, c.hr);
  const hm = hr.getByRole("main");
  await hr.goto("/hr/announcements");
  await hm.getByRole("button", { name: "New announcement" }).click({ timeout: 15_000 });
  const form = hr.getByRole("dialog", { name: "New announcement" });
  await form.getByLabel(/^Title/).fill(title);
  await form.getByLabel(/^Message/).fill("The office is closed on Saturday for electrical maintenance. Work from home if you are rostered.");
  await expect(form.getByRole("radio", { name: "All branches" })).toHaveAttribute("aria-checked", "true");
  await form.getByRole("switch", { name: "Pin to the top" }).click();
  await form.getByRole("button", { name: "Publish" }).click();
  await expect(hr.getByRole("status", { name: "Announcement published" })).toBeVisible({ timeout: 15_000 });
  const post = hm.getByRole("article", { name: title });
  await expect(post.getByText("Pinned")).toBeVisible({ timeout: 15_000 });
  await expect(post.getByText(/^0 of \d+ read$/)).toBeVisible();

  // The employee sees it pinned on the dashboard and opens it from there.
  const reader = await as(browser, c.reader);
  const rm = reader.getByRole("main");
  const card = rm.getByRole("region", { name: "Pinned announcements" });
  await card.getByRole("link", { name: title }).click({ timeout: 15_000 });
  await expect(reader).toHaveURL(/\/announcements#announcement-/);
  const opened = rm.getByRole("article", { name: title });
  await expect(opened.getByRole("button", { name: title })).toHaveAttribute("aria-expanded", "true", { timeout: 15_000 });
  await expect(opened.getByText("Unread")).toBeHidden({ timeout: 15_000 });

  // HR's count rises.
  await hr.reload();
  await expect(hm.getByRole("article", { name: title }).getByText(/^1 of \d+ read$/)).toBeVisible({ timeout: 15_000 });

  // Archive hides it; Undo brings it back.
  await hm.getByRole("button", { name: `Archive ${title}` }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  const archived = hr.getByRole("status", { name: "Archived" });
  await expect(archived).toBeVisible({ timeout: 15_000 });
  await expect(hm.getByRole("article", { name: title })).toBeHidden({ timeout: 15_000 });
  await archived.getByRole("button", { name: "Undo" }).click();
  await expect(hm.getByRole("article", { name: title })).toBeVisible({ timeout: 15_000 });
});
