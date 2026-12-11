import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

// Reports against the real API (14-01; RPT-001, RPT-004): an HR user opens each report over
// the company's journey data, filters by branch and exports a CSV. Each browser project works
// in its own company (apitest.SeedBrowser), as its own HR account so the journeys' other
// accounts stay under the sign-in limit. Synthetic data only.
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
  if ((page.viewportSize()?.width ?? 0) < 900)
    await page.getByRole("button", { name: "Toggle navigation" }).click();
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
}

test("HR reads and exports the reports", async ({ page }, info) => {
  test.setTimeout(120_000);
  const c = company(info.project.name);
  await signIn(page, c.hr);
  await page.goto("/reports");
  const main = page.getByRole("main");
  const headcount = main.getByRole("table", {
    name: "Headcount by branch and department",
  });
  await expect(headcount).toContainText(c.branch, { timeout: 15_000 });
  await expect(
    main.getByRole("heading", { name: /^Headcount: \d+/ }),
  ).toBeVisible();

  await expect(main.getByRole("option", { name: c.branch })).toBeAttached();
  await main.getByLabel(/^Branch/).selectOption({ label: c.branch });
  await expect(headcount).toContainText(c.branch);
  await expect(headcount).not.toContainText("Not recorded");

  const download = page.waitForEvent("download");
  await main.getByRole("button", { name: "Export CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(
    /^headcount-\d{4}-\d{2}-\d{2}\.csv$/,
  );
  const text = await readFile((await file.path())!, "utf8");
  expect(text).toContain("Branch,Department,People");
  expect(text).toContain(c.branch);

  await main.getByRole("button", { name: "Joiners and leavers" }).click();
  await expect(
    main.getByRole("table", { name: "Joiners and leavers by month" }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("Attrition", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(main.getByRole("region", { name: "Leave by type" })).toBeVisible(
    { timeout: 15_000 },
  );
  await main.getByRole("button", { name: "Attendance" }).click();
  await expect(main.getByRole("region", { name: "Attendance" })).toBeVisible({
    timeout: 15_000,
  });
  await main.getByRole("button", { name: "Timesheet hours" }).click();
  await expect(
    main.getByRole("region", { name: /^Timesheet hours/ }),
  ).toBeVisible({ timeout: 15_000 });

  // A period over 366 days is refused before anything is asked.
  const from = main.getByLabel(/^From/);
  await from.fill("2020-01-01");
  await expect(main.getByRole("alert")).toContainText("at most 366 days");
  await signOut(page, "Hema HR");
});
