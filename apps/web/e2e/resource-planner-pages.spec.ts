import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The resource planner at every size and theme (12-05, Resources.dc.html; IMP-141): layout and
// accessibility over e2e/mock-api.mjs data with worst-case names and designations, an
// over-allocated row, the bench, a joiner and a leaver. Behaviour runs against the real API in
// e2e/real-api/resource-planner.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/resource-planner";

test("the resource planner", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/team/resources");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Resource planner" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Figures for December 2026" })).toContainText("76%");
  const table = main.getByRole("table", { name: "Allocation by person" });
  await expect(table).toContainText("120% · Over-allocated");
  await expect(table).toContainText("Venkatanarasimharajuvaripeta");
  await expect(table).toContainText("Joins 7 Dec");
  await expect(table).toContainText("Leaves 19 Dec");
  // Z-92e (D-47): a person whose branch has a holiday shows their own working days.
  await expect(table).toContainText("Software Engineer · 22 working days");
  await expect(main).toContainText("weekly offs and their branch's holidays left out (23 for the company)");
  await expect(main.getByRole("list", { name: "Legend" })).toContainText("Other projects");
  if (info.project.name.startsWith("desktop"))
    await expect(page.getByRole("navigation").getByRole("link", { name: "Resource planner" }).first()).toHaveAttribute("aria-current", "page");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-planner.png`, fullPage: true });

  await main.getByRole("button", { name: "Adjust Arjun Subramanian" }).click();
  const drawer = page.getByRole("dialog", { name: "Adjust Arjun Subramanian" });
  await expect(drawer.getByRole("button", { name: /Change allocation on/ }).first()).toBeVisible();
  await expect(drawer).toContainText("Other projects");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-adjust.png`, fullPage: true });
});