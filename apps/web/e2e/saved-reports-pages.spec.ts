import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Saved reports at every size and theme (IMP-181): the list, one saved report run now and its
// schedule dialog, over e2e/mock-api.mjs data with a long name. Behaviour runs against the real
// API in e2e/real-api/saved-reports.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/saved-reports";

test("saved reports", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/reports/saved");
  const main = page.getByRole("main");
  const list = main.getByRole("table", { name: "Saved reports" });
  await expect(list).toContainText("Monthly headcount", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-list.png`,
    fullPage: true,
  });
  await list.getByRole("link", { name: "Monthly headcount" }).click();
  await expect(
    main.getByRole("table", { name: "Headcount by branch and department" }),
  ).toContainText("Engineering", { timeout: 15_000 });
  await expect(main.getByText("Monthly on the 1st at 09:00")).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-report.png`,
    fullPage: true,
  });
  await main.getByRole("button", { name: "Schedule", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Divya Natarajan")).toBeVisible();
  // Z-92a (D-42): the last day of the month is a choice.
  await expect(dialog.getByRole("combobox", { name: "Send on" }).locator("option", { hasText: "The last day" })).toHaveCount(1);
  // Z-40e1 (D-30 (2)): an aggregate report's schedule may attach a file.
  await expect(dialog.getByRole("combobox", { name: "Attach a file" })).toHaveValue("pdf");
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-schedule.png`,
    fullPage: true,
  });
});
