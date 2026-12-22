import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Team reports at the checked sizes (Z-40c1; owner decision D-24 (6)): layout and accessibility over
// the mock's figures. Who counts as a direct report is the API's rule (TestTeamReports).
const EVIDENCE = "../../.project/implementation/evidence/s14";

test("team reports", async ({ page }, info) => {
  await signInAs(page, "e2e-manager");
  await page.goto("/team/reports");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Leave by type" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Leave by type" })).toContainText("Casual leave");
  await expectClean(page);
  await main.getByRole("button", { name: "Timesheet hours" }).click();
  await expect(main.getByRole("table", { name: "Timesheet hours by project" })).toContainText("ERP rollout");
  await expect(main.getByRole("table", { name: "Timesheet hours by project" })).toContainText("16 h");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-team-reports.png`, fullPage: true });
});
