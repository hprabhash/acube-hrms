import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

// Reports against the real API (14-01; RPT-001, RPT-004): an HR user opens each report over
// the company's journey data, filters by branch and exports a CSV, then opens the people
// overview built from the same reports (IMP-072). Each browser project works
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
  // The account menu is on the avatar in the top bar (IMP-075).
  await page.getByRole("button", { name: new RegExp("^Account menu: " + name) }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
}

test("HR reads and exports the reports, then the people overview", async ({ page }, info) => {
  test.setTimeout(120_000);
  const c = company(info.project.name);
  await signIn(page, c.hr);
  await page.goto("/reports");
  const main = page.getByRole("main");
  const headcount = main.getByRole("table", {
    name: "Headcount by branch and department",
  });
  await expect(headcount).toContainText(c.branch, { timeout: 15_000 });
  const heading = main.getByRole("heading", { name: /^Headcount: \d+/ });
  await expect(heading).toBeVisible();
  const total = (await heading.textContent())!.match(/\d+/)![0];

  await expect(main.getByRole("option", { name: c.branch })).toBeAttached();
  await main.getByLabel(/^Branch/).selectOption({ label: c.branch });
  await expect(headcount).toContainText(c.branch);
  await expect(headcount).not.toContainText("Not recorded");

  // The API makes the CSV as a private export file of theirs, downloaded through a short link
  // (D-08, Z-09b3a).
  const download = page.waitForEvent("download");
  await main.getByRole("button", { name: "Export CSV" }).click();
  const file = await download;
  await expect(main.getByText(/Only you can download it; it is deleted after 24 hours\./)).toBeVisible();
  expect(file.suggestedFilename()).toMatch(
    /^headcount-\d{4}-\d{2}-\d{2}\.csv$/,
  );
  const text = await readFile((await file.path())!, "utf8");
  expect(text).toContain("Branch,Department,People");
  expect(text).toContain(c.branch);

  await main.getByRole("button", { name: "Joiners and leavers", exact: true }).click();
  await expect(
    main.getByRole("table", { name: "Joiners and leavers by month" }),
  ).toBeVisible({ timeout: 15_000 });
  // The attrition figure and, since Z-51h, the attrition-by-branch column share the word.
  await expect(main.getByText("Attrition", { exact: true }).first()).toBeVisible();
  await main.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(main.getByRole("region", { name: "Leave by type" })).toBeVisible(
    { timeout: 15_000 },
  );
  await main.getByRole("button", { name: "Attendance", exact: true }).click();
  await expect(main.getByRole("region", { name: "Attendance" })).toBeVisible({
    timeout: 15_000,
  });
  await main.getByRole("button", { name: "Timesheet hours", exact: true }).click();
  await expect(
    main.getByRole("region", { name: /^Timesheet hours/ }),
  ).toBeVisible({ timeout: 15_000 });

  // A period over 366 days is refused before anything is asked.
  const from = main.getByLabel(/^From/);
  await from.fill("2020-01-01");
  await expect(main.getByRole("alert")).toContainText("at most 366 days");

  // The people overview (03-01; IMP-072) shows the same headcount, and only the cards her
  // codes allow: she reads leave and attendance, and decides no approvals.
  await page.goto("/hr");
  const kpis = main.getByRole("region", { name: "Key figures" });
  await expect(kpis.getByText(total, { exact: true }).first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(kpis.getByText("People employed in all branches")).toBeVisible();
  await expect(
    main.getByRole("region", { name: "Attendance today" }),
  ).toContainText("people checked in", { timeout: 15_000 });
  // UX-A-035: one leave card with the approved days, the pending requests and today's leave.
  await expect(
    main.getByRole("region", { name: /^Leave overview · / }),
  ).toContainText("days approved", { timeout: 15_000 });
  await expect(
    main.getByRole("region", { name: "Department distribution" }),
  ).toBeVisible();
  await expect(
    main.getByRole("region", { name: /^Leave overview · / }),
  ).toContainText("on leave today", { timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Waiting for you" })).toHaveCount(
    0,
  );
  const stats = main.getByRole("table", { name: "Branch statistics" });
  await expect(stats).toContainText(c.branch);
  // UX-A-032: the branch filter is a segmented radio group, or a select past five branches.
  const radio = main.getByRole("radio", { name: c.branch });
  await expect(radio.or(main.getByRole("option", { name: c.branch }))).toBeAttached();
  if (await radio.count()) await radio.click();
  else await main.getByRole("combobox", { name: /^Branch/ }).selectOption({ label: c.branch });
  await expect(
    kpis.getByText(`People employed in ${c.branch}`),
  ).toBeVisible();
  await expect(stats).toContainText(c.branch, { timeout: 15_000 });
  await expect(stats).toContainText("All branches");
  await expect(main.getByRole("alert")).toHaveCount(0);
  await signOut(page, "Hema HR");
});
