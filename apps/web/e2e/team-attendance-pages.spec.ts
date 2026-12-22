import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Team attendance at the checked sizes (Z-32c; owner decisions D-01, D-22b (8)): layout and
// accessibility over the mock's month. Who counts as a direct report is the API's rule, covered by
// its tests (TestTeamAttendance).
const EVIDENCE = "../../.project/implementation/evidence/team-attendance";

test("team attendance", async ({ page }, info) => {
  await signInAs(page, "e2e-manager");
  await page.goto("/team/attendance");
  const table = page.getByRole("main").getByRole("table", { name: /^Team attendance, / });
  await expect(table).toBeVisible({ timeout: 15_000 });
  await expect(table.getByRole("row", { name: /Meenakshi/ })).toContainText("2 for HR");
  await expect(table.getByRole("row", { name: /Meena Krishnan/ })).toContainText("None");
  // Z-32g2 (D-22b (5)): the team's overtime to approve.
  const overtime = page.getByRole("main").getByRole("list", { name: /^Overtime, / });
  await expect(overtime.getByRole("listitem", { name: /Meenakshi/ })).toContainText("3 h approved");
  await expect(overtime.getByRole("listitem", { name: "Ravi Shankar" })).toContainText("not eligible for overtime pay");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-team-attendance.png`, fullPage: true });
});

test("team attendance is refused without an employee record", async ({ page }) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/team/attendance");
  await expect(page.getByRole("main")).toContainText(/team attendance/i);
  await expect(page.getByRole("table", { name: /^Team attendance, / })).toHaveCount(0);
});
