import { expect, test, type Browser, type Page } from "@playwright/test";

// Appraisals against the real API (IMP-182, IMP-183; owner decision 2026-12-16 item 23): Apu, who
// manages appraisals for every branch, opens a cycle; Esha writes her self-review; Manu, her manager,
// rates her; Apu signs it off; Esha then sees the rating and the comments; Apu closes the cycle. Each
// browser project works in its own company (apitest.SeedBrowser) over the run's fresh database, so the
// cycle is this year's, as the opening form suggests. Fictional sample data only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { hr: "apu@tenant-a.example", employee: "esha@tenant-a.example", manager: "manu@tenant-a.example" }
    : { hr: "apu@tenant-b.example", employee: "esha@tenant-b.example", manager: "manu@tenant-b.example" };

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

test("HR opens a cycle; the employee reviews, the manager rates, HR signs off", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const c = company(info.project.name);

  // Apu opens this year's cycle with the settings' scale and the suggested dates.
  const hr = await as(browser, c.hr);
  const hm = hr.getByRole("main");
  await hr.goto("/hr/appraisals");
  const openButton = hm.getByRole("button", { name: "Open cycle" });
  await expect(openButton).toBeEnabled({ timeout: 15_000 });
  await openButton.click();
  const dialog = hr.getByRole("dialog", { name: "Open an appraisal cycle" });
  const year = await dialog.getByLabel("Year").inputValue();
  expect(year).toMatch(/^20\d\d$/);
  await dialog.getByRole("button", { name: "Open cycle" }).click();
  await expect(hr.getByRole("status", { name: "Cycle opened" }).filter({ hasText: "The cycle is open." })).toBeVisible({ timeout: 15_000 });

  // Esha writes her self-review.
  const esha = await as(browser, c.employee);
  const em = esha.getByRole("main");
  await esha.goto("/appraisals");
  const card = em.getByRole("region", { name: `Appraisal ${year}` });
  await card.getByLabel("Your self-review").fill("Fictional: led the release of the leave module.", { timeout: 15_000 });
  await card.getByRole("button", { name: "Submit self-review" }).click();
  await expect(esha.getByRole("status", { name: "Self-review submitted" })).toContainText("Your self-review is submitted.", { timeout: 15_000 });
  await expect(card).toContainText("Your rating is shown once HR has signed your appraisal off.");

  // Manu rates her.
  const manu = await as(browser, c.manager);
  const mm = manu.getByRole("main");
  await manu.goto("/appraisals/team");
  await mm.getByRole("button", { name: "Rate Esha E" }).click({ timeout: 15_000 });
  const rate = manu.getByRole("dialog");
  await expect(rate).toContainText("led the release of the leave module");
  // The overall rating is a radio group of chips (UX-E-410).
  await rate.getByRole("radiogroup", { name: "Overall rating" }).getByRole("radio", { name: /^4 · / }).click();
  await rate.getByLabel("Comments").fill("Fictional: steady delivery; mentors new joiners.");
  await rate.getByRole("button", { name: "Submit rating" }).click();
  await expect(manu.getByRole("status", { name: "Rating saved" }).filter({ hasText: "Your rating of Esha E is saved." })).toBeVisible({ timeout: 15_000 });

  // Apu signs it off.
  await hr.goto("/hr/appraisals");
  await hm.getByRole("link", { name: new RegExp(`Appraisal ${year}`) }).click({ timeout: 15_000 });
  await hm.getByRole("button", { name: "Review and sign off Esha E" }).click({ timeout: 15_000 });
  const review = hr.getByRole("dialog");
  await expect(review).toContainText("steady delivery", { timeout: 15_000 });
  await review.getByRole("button", { name: "Sign off" }).click();
  await expect(hr.getByRole("status", { name: "Appraisal signed off" }).filter({ hasText: "Esha E's appraisal is signed off." })).toBeVisible({ timeout: 15_000 });

  // Esha sees the rating and the comments.
  await esha.reload();
  const done = em.getByRole("region", { name: `Appraisal ${year}` });
  await expect(done).toContainText("4 · ", { timeout: 15_000 });
  await expect(done).toContainText("mentors new joiners");

  // Apu closes the cycle.
  await hm.getByRole("button", { name: "Close cycle" }).click();
  await hr.getByRole("dialog").getByRole("button", { name: "Close cycle" }).click();
  await expect(hr.getByRole("status", { name: "Cycle closed" }).filter({ hasText: `The ${year} cycle is closed.` })).toBeVisible({ timeout: 15_000 });

  await esha.context().close();
  await manu.context().close();
  await hr.context().close();
});
