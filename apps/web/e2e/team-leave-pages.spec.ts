import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Team leave at every size and theme (IMP-073): layout and accessibility over the mock's leave
// requests. Who counts as a direct report is the API's rule, covered by its tests.
const EVIDENCE = "../../.project/implementation/evidence/team-leave";

test("team leave", async ({ page }, info) => {
  await signInAs(page, "e2e-manager");
  await page.goto("/team/leave");
  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: /^Coming up/ })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: /^Away today/ })).toBeVisible();
  // KL-99: the week strip, five days.
  await expect(main.getByRole("region", { name: /^Who's away (this|next) week$/ }).getByRole("listitem")).toHaveCount(5);
  await expect(main.getByRole("status")).toHaveCount(0);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-team-leave.png`, fullPage: true });
});

test("team leave is refused without an employee record", async ({ page }) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/team/leave");
  await expect(page.getByRole("main")).toContainText(/team leave/i);
  await expect(page.getByRole("region", { name: /^Coming up/ })).toHaveCount(0);
});
