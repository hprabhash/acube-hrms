import { expect, test, type Browser, type Page } from "@playwright/test";

// Onboarding against the real API (HR-006; IMP-121, IMP-122 point 10): HR adds a new joiner from
// the drawer; a seeded joiner who can sign in ticks "Proof of age" on their own checklist; HR
// verifies it on the joiner's record and moves them stage by stage to joined. Each browser project
// works in its own company (apitest.SeedBrowser). Synthetic data only; the name carries the run.
//
// NOT RUN YET: it needs a browser seed that apitest.SeedBrowser does not have (IMP-122 report):
//  - hr@tenant-*.example also holds onboarding.manage (all branches);
//  - a joiner who can sign in, joiner@tenant-*.example ("Jaya Joshi"): an employee in status
//    onboarding with an onboarding at offer_accepted, joining today, Devi as manager, created as
//    POST /hr/onboarding does (default template), and the user linked to that employee.
// One sign-in each keeps both identifiers under the sign-in limit across the journeys.
const PASSWORD = "Correct-Horse-Battery-9";
const JOINER = "Jaya Joshi";

const company = (project: string) =>
  project.startsWith("desktop") ? { hr: "hr@tenant-a.example", joiner: "joiner@tenant-a.example" } : { hr: "hr@tenant-b.example", joiner: "joiner@tenant-b.example" };

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

test("HR adds a joiner; a joiner ticks an item; HR verifies it and moves them to joined", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const c = company(info.project.name);
  const run = Date.now().toString(36).toUpperCase();

  // HR adds a new joiner with the pickers.
  const hr = await as(browser, c.hr);
  const hm = hr.getByRole("main");
  await hr.goto("/hr/onboarding");
  await hm.getByRole("button", { name: "Add new joiner" }).click({ timeout: 15_000 });
  const form = hr.getByRole("dialog", { name: "Add a new joiner" });
  await expect(form.getByRole("radiogroup", { name: "Branch" }).getByRole("radio").first()).toBeVisible({ timeout: 15_000 });
  await form.getByLabel(/^First name/).fill("Nila");
  await form.getByLabel(/^Last name/).fill(`Run ${run}`);
  await form.getByLabel(/^Personal email/).fill(`nila.${run.toLowerCase()}@personal.example`);
  await form.getByLabel(/^Designation/).selectOption({ index: 1 });
  await form.getByLabel(/^Department/).selectOption({ index: 1 });
  await form.getByLabel(/^Annual CTC offered/).fill("900000");
  await form.getByLabel(/^Joining date/).fill(new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10));
  await form.getByLabel(/^Reporting manager/).selectOption({ index: 1 });
  await form.getByRole("switch", { name: "Request the welcome email" }).click();
  await form.getByRole("button", { name: "Add joiner" }).click();
  await expect(hr.getByRole("status", { name: `Nila Run ${run} added` })).toBeVisible({ timeout: 15_000 });
  await expect(hm.getByRole("region", { name: "Offer accepted" }).getByRole("button", { name: `Nila Run ${run}` })).toBeVisible();

  // The seeded joiner sees Onboarding in their menu and ticks an item.
  const joiner = await as(browser, c.joiner);
  if (info.project.name.startsWith("desktop")) await expect(joiner.getByRole("navigation").locator('a[href="/onboarding"]')).toBeVisible({ timeout: 15_000 });
  await joiner.goto("/onboarding");
  const tick = joiner.getByRole("main").getByRole("checkbox", { name: "Proof of age" });
  await expect(tick).toHaveAttribute("aria-checked", "false", { timeout: 15_000 });
  await tick.click();
  await expect(tick).toHaveAttribute("aria-checked", "true");
  await expect(joiner.getByRole("status", { name: "Proof of age done" })).toBeVisible();

  // HR verifies it and moves them to joined, one stage at a time.
  await hr.reload();
  await hm.getByRole("region", { name: "Pipeline" }).getByRole("button", { name: JOINER }).click({ timeout: 15_000 });
  const sheet = hr.getByRole("dialog", { name: JOINER });
  await sheet.getByRole("button", { name: "Verify Proof of age" }).click({ timeout: 15_000 });
  await expect(hr.getByRole("status", { name: "Proof of age verified" })).toBeVisible();
  for (const stage of ["Documents", "IT setup", "Joined"]) {
    await sheet.getByRole("button", { name: "Move to next stage" }).click();
    await expect(hr.getByRole("status", { name: `${JOINER} moved to ${stage}` })).toBeVisible({ timeout: 15_000 });
  }
  await expect(sheet.getByRole("link", { name: "Open profile" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Move to next stage" })).toHaveCount(0);
});
