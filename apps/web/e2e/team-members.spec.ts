import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// My team (D-01, Z-11; KL-80) at every size and theme: the menu item for a manager, the list, and a
// report's card with leave balances and attendance, over the mock's two direct reports. Who counts
// as a direct report, and the limited fields, are the API's rules, covered by its tests.
const EVIDENCE = "../../.project/implementation/evidence/team-members";

test("my team, list and a report", async ({ page }, info) => {
  await signInAs(page, "e2e-manager");
  await page.goto("/team/members");
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "My team" });
  await expect(table).toBeVisible({ timeout: 15_000 });
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(main).toContainText("2 people report to you");
  // Z-37a (D-27 (5)): the devices the team holds, one overdue.
  const devices = main.getByRole("table", { name: "Devices your team holds" });
  await expect(devices).toContainText("LAP-0102");
  await expect(devices).toContainText("Overdue since 10 Dec 2026");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-list.png`, fullPage: true });

  await table.getByRole("link", { name: "Meenakshi Sundaram Venkataraman Iyer" }).click();
  await expect(main.getByRole("heading", { name: "Meenakshi Sundaram Venkataraman Iyer" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("list", { name: "Leave balances, 2026" })).toBeVisible();
  await expect(main.getByRole("list", { name: "This month" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Back to My team" })).toHaveAttribute("href", "/team/members");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-member.png`, fullPage: true });
});

test("my team is in the menu for a manager only", async ({ page }, info) => {
  test.skip(!info.project.name.startsWith("desktop"), "the sidebar is a sheet below desktop; the menu rule is unit-tested");
  await signInAs(page, "e2e-manager");
  await page.goto("/");
  // By address: a tablet's sidebar shows icons only.
  await expect(page.getByRole("navigation").locator('a[href="/team/members"]')).toHaveCount(1, { timeout: 15_000 });
  await signInAs(page, "e2e-employee");
  await page.goto("/");
  await expect(page.getByRole("navigation").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("navigation").locator('a[href="/team/members"]')).toHaveCount(0);
});
