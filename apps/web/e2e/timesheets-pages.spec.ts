import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The timesheet, a week in the approvals inbox and HR's timesheet weeks at every size and
// theme (13-01, 13-02, 05-01): layout and accessibility over e2e/mock-api.mjs data with
// worst-case names, a returned week with a long reason and a 12-hour day. Behaviour runs
// against the real API in e2e/real-api/timesheets.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s12";

test("my timesheet", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/timesheets?week=2026-11-30");
  const main = page.getByRole("main");
  await expect(main.getByRole("note")).toContainText(
    "split Wednesday's twelve hours",
    { timeout: 15_000 },
  );
  // From 900px the day strip; below it the day tablist (UX-C-015).
  await expect(
    main
      .getByRole("list", { name: "Days of 30 Nov – 6 Dec 2026" })
      .or(main.getByRole("tablist", { name: "Day" })),
  ).toBeVisible();
  await expect(
    main.getByRole("region", { name: "Week summary" }),
  ).toContainText("Claims Portal");
  // IMP-421: on a phone, each day's hours fit inside its tile.
  const cut = await main.getByRole("tab").evaluateAll((els) => els.filter((el) => el.scrollHeight > el.clientHeight).map((el) => el.textContent));
  expect(cut, "a day tile cuts its hours off").toEqual([]);
  // Z-34a (D-23 (1)): a project manager's question on the week.
  await expect(
    main.getByRole("list", { name: "Questions from project managers" }),
  ).toContainText("Which ticket does Monday's three-hour review belong to?");
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-my-timesheet.png`,
    fullPage: true,
  });
  await main.getByRole("button", { name: "Add entry for Mon 30 Nov" }).click();
  const dialog = page.getByRole("dialog", { name: "Add entry" });
  await dialog
    .getByLabel("Client")
    .selectOption({
      label: "Kaveri Retail and Consumer Distribution Private Limited",
    });
  await expect(dialog.getByLabel("Project")).toBeEnabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-entry.png` });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await main.getByRole("button", { name: "Submit week" }).click();
  await expect(
    page.getByRole("alertdialog", {
      name: "Submit timesheet for 30 Nov – 6 Dec 2026?",
    }),
  ).toContainText("Fri 4 Dec has zero hours");
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-submit.png`,
  });
});

test("the entries table fits a desktop and a long Jira reference stays in its cell", async ({ page }, info) => {
  test.skip(!info.project.name.startsWith("desktop"), "the table scrolls sideways by design below desktop width");
  await signInAs(page, "e2e-employee");
  await page.goto("/timesheets?week=2026-11-30");
  const table = page.getByRole("table", { name: /^Entries for / });
  await expect(table).toBeVisible({ timeout: 15_000 });
  // No sideways scroll at 1440px: every day's Add button is in view.
  const scroller = table.locator("xpath=..");
  const fits = await scroller.evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(fits, "the entries table scrolls sideways on a desktop").toBe(true);
  // The mock data's reference, KRTPOSMODERNISATION-104251, is wider than its 96px column.
  const chips = table.getByText("KRTPOSMODERNISATION-104251");
  expect(await chips.count()).toBeGreaterThan(0);
  for (const chip of await chips.all()) {
    const inside = await chip.evaluate((el) => {
      const cell = el.closest('[role="cell"]')!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return r.left >= cell.left - 0.5 && r.right <= cell.right + 0.5;
    });
    expect(inside, "the Jira reference spills out of its cell").toBe(true);
  }
});

test("a week in the approvals inbox", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/team/approvals");
  await page
    .getByRole("button", { name: /^Timesheets/ })
    .click({ timeout: 15_000 });
  // The queue and the selected week's detail with its entries table (UX-C-019).
  await expect(page.getByRole("list", { name: "Waiting for your decision" })).toBeVisible();
  const pane = page.getByRole("region", { name: /timesheet for 30 Nov – 6 Dec 2026/ });
  await expect(pane).toContainText("Timesheet for 30 Nov – 6 Dec 2026");
  await expect(pane.getByRole("table", { name: "Entries, 30 Nov – 6 Dec 2026" })).toBeVisible();
  // The last 6 weeks and the median turnaround beside the figures, and the queue's Filter.
  await expect(page.getByRole("img", { name: "Approved hours per week: 212, 230, 224, 238, 226, 231" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Timesheet metrics" })).toContainText("median turnaround 1.2 days");
  await expect(page.getByRole("button", { name: "Filter" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-approvals.png`,
    fullPage: true,
  });
});

test("HR's timesheet weeks", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/timesheets");
  await expect(
    page.getByRole("main").getByRole("table", { name: "Timesheet weeks" }),
  ).toContainText("Meenakshi Sundaram", { timeout: 15_000 });
  // Z-34c (D-23 (5), D-08): the hours export, for holders of timesheets.export.
  await expect(
    page.getByRole("main").getByRole("region", { name: "Export hours" }),
  ).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-weeks.png`,
    fullPage: true,
  });
});

test("timesheet weeks refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/timesheets");
  await expect(page.getByRole("main")).toContainText(
    "You don't have access to timesheets",
  );
});
