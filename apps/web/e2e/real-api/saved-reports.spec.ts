import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

// Saved reports against the real API (IMP-181; RPT-002): an HR user saves the headcount for one
// branch, opens it from the saved reports, exports it through the API, schedules it for herself
// and deletes it. Each browser project works in its own company (apitest.SeedBrowser) as its own
// HR account. Synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { hr: "hr@tenant-a.example", branch: "Head office A" }
    : { hr: "hr@tenant-b.example", branch: "Head office B" };

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
}

async function signOut(page: Page, name: string) {
  await page.getByRole("button", { name: new RegExp("^Account menu: " + name) }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
}

test("HR saves, opens, exports, schedules and deletes a saved report", async ({ page }, info) => {
  test.setTimeout(120_000);
  const c = company(info.project.name);
  const name = `Headcount ${info.project.name} ${Date.now()}`;
  await signIn(page, c.hr);
  await page.goto("/reports");
  const main = page.getByRole("main");
  const headcount = main.getByRole("table", {
    name: "Headcount by branch and department",
  });
  await expect(headcount).toContainText(c.branch, { timeout: 15_000 });
  await expect(main.getByRole("option", { name: c.branch })).toBeAttached();
  await main.getByLabel(/^Branch/).selectOption({ label: c.branch });

  await main.getByRole("button", { name: "Save this report" }).click();
  const save = page.getByRole("dialog");
  await save.getByLabel(/^Name/).fill(name);
  await save.getByRole("button", { name: "Save report" }).click();
  await expect(main.getByRole("status")).toContainText(`Saved as “${name}”.`);
  await main.getByRole("link", { name: "Open saved reports" }).click();
  await expect(page).toHaveURL(/\/reports\/saved$/);

  const list = main.getByRole("table", { name: "Saved reports" });
  await list.getByRole("link", { name }).click();
  await expect(main.getByRole("heading", { name })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("heading", { name: /^Headcount: \d+/ })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Headcount by branch and department" })).toContainText(c.branch);

  // The export is built and recorded by the API as a private file of theirs, downloaded through a
  // short link (D-08, Z-09b).
  const download = page.waitForEvent("download");
  await main.getByRole("button", { name: "Export CSV" }).click();
  const file = await download;
  await expect(main.getByText(/Only you can download it; it is deleted after 24 hours\./)).toBeVisible();
  expect(file.suggestedFilename()).toMatch(/^headcount-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = await readFile((await file.path())!, "utf8");
  expect(text).toContain("Branch,Department,People");
  expect(text).toContain(c.branch);

  await main.getByRole("button", { name: "Schedule" }).click();
  const schedule = page.getByRole("dialog");
  await expect(schedule.getByRole("heading", { name: `Schedule · ${name}` })).toBeVisible();
  await schedule.getByLabel("Hema HR").check();
  await schedule.getByRole("button", { name: "Schedule" }).click();
  await expect(main.getByText("Report scheduled.")).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("Monthly on the 1st at 09:00")).toBeVisible();

  await main.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/reports\/saved$/, { timeout: 15_000 });
  await expect(main.getByRole("link", { name })).toHaveCount(0);
  await signOut(page, "Hema HR");
});
