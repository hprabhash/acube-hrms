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
  // Z-40d2 (D-24 (8)): a count opens the people behind it.
  await main.getByRole("button", { name: /show who: / }).first().click();
  const people = page.getByRole("dialog");
  await expect(people.getByText("Meenakshi Sundaram")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-drill.png`, fullPage: true });
  await page.keyboard.press("Escape");
  await expect(people).toHaveCount(0);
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
  // Z-40b1 (D-24 (5)): utilisation by person and project, and assets by category and holder.
  await main.getByRole("button", { name: "Utilisation" }).click();
  await expect(
    main.getByRole("table", { name: "Utilisation by person" }),
  ).toBeVisible();
  await expect(main.getByRole("table", { name: "Hours by project" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-utilisation.png`,
    fullPage: true,
  });
  await main.getByRole("button", { name: "Assets", exact: true }).click();
  await expect(main.getByRole("table", { name: "Assets by category" })).toBeVisible();
  await expect(main.getByRole("table", { name: "Who holds assets" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-assets.png`,
    fullPage: true,
  });
  // Z-40b2 (D-24 (5)): the access review, as of today with no period.
  await main.getByRole("button", { name: "Access review" }).click();
  await expect(main.getByRole("table", { name: "Access by account" })).toBeVisible();
  await expect(main.getByLabel("From")).toHaveCount(0);
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-access-review.png`,
    fullPage: true,
  });
});
