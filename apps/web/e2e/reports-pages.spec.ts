import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Reports at every size and theme (14-01): layout and accessibility over e2e/mock-api.mjs data
// with long branch and project names. Behaviour runs against the real API in
// e2e/real-api/reports.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s14";

test("reports", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/reports");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("table", { name: "Headcount by branch and department" }),
  ).toContainText("Engineering", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-headcount.png`,
    fullPage: true,
  });
  await main.getByRole("button", { name: "Joiners and leavers" }).click();
  await expect(
    main.getByRole("table", { name: "Joiners and leavers by month" }),
  ).toBeVisible();
  // Z-40a (D-24 (2)): resignations and other exits, and the 12 months to the last day.
  await expect(main.getByText("Resigned", { exact: true }).first()).toBeVisible();
  await expect(main.getByText("Attrition, 12 months to 12 Dec 2026")).toBeVisible();
  await expect(
    main
      .getByRole("table", { name: "Joiners and leavers by month" })
      .getByRole("columnheader", { name: "Other exits" }),
  ).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-movement.png`,
    fullPage: true,
  });
  await main.getByRole("button", { name: "Timesheet hours" }).click();
  await expect(
    main.getByRole("table", { name: "Timesheet hours by project" }),
  ).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-timesheet-hours.png`,
    fullPage: true,
  });
});
