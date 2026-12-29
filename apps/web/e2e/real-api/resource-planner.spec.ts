import { expect, test, type Page } from "@playwright/test";

// The resource planner against the real API (12-05; PRJ-006; IMP-140, IMP-141). A project manager
// (Karthik P, seeded by apitest.SeedBrowser with branch-limited project grants) opens it from the
// menu, finds Arjun P over-allocated (80% on PLN-POS, which Karthik manages, and 40% on a project
// with no manager, folded into "Other projects"), ends the POS assignment on the month's first
// day, and the flag goes. HR (all-branch assignments.view, no manage) reads the same month and
// may only view. Scope, weighting and isolation are covered by TestResourcePlanner and
// db/tests/89_resource_planner.sql. Synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";
const tenant = (project: string) => (project.startsWith("desktop") ? "tenant-a" : "tenant-b");

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
}

async function openPlanner(page: Page) {
  const nav = page.getByRole("navigation").getByRole("link", { name: "Resource planner" }).first();
  if (await nav.isVisible()) await nav.click();
  else await page.goto("/team/resources");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Resource planner" })).toBeVisible({ timeout: 15_000 });
  return main;
}

const arjun = (page: Page) => page.getByRole("main").getByRole("row").filter({ hasText: "Arjun P" });

test("a project manager ends an assignment and the over-allocation goes", async ({ page }, info) => {
  test.setTimeout(120_000);
  await signIn(page, `pm@${tenant(info.project.name)}.example`);
  const main = await openPlanner(page);
  await expect(main.getByText(/The target and limits are provisional until your company sets them/)).toBeVisible();
  await expect(arjun(page)).toContainText("120% · Over-allocated");
  await expect(arjun(page).getByRole("img")).toHaveAttribute("aria-label", "POS Modernisation 80%, Other projects 40%. Total 120%, over-allocated");

  // Read the month before the drawer opens: the modal hides the page from the accessibility tree.
  const first = /^Figures for (.+)$/.exec((await main.getByRole("region", { name: /^Figures for / }).getAttribute("aria-label")) ?? "");
  await main.getByRole("button", { name: "Adjust Arjun P" }).click();
  const drawer = page.getByRole("dialog", { name: "Adjust Arjun P" });
  await expect(drawer).toContainText("40% this month on projects other managers run");
  await drawer.getByRole("button", { name: "End assignment on POS Modernisation" }).click();
  const month = new Date(`1 ${first?.[1] ?? ""}`);
  const day = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}-01`;
  await drawer.getByLabel("Last day").fill(day);
  await drawer.getByRole("button", { name: "Confirm end" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Assignment ended" })).toBeVisible({ timeout: 15_000 });
  await expect(arjun(page)).not.toContainText("Over-allocated", { timeout: 15_000 });
});

test("HR reads the planner but cannot adjust it", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signIn(page, `hr@${tenant(info.project.name)}.example`);
  const main = await openPlanner(page);
  await expect(main.getByRole("region", { name: /^Figures for / })).toContainText("Active in the month");
  await expect(main.getByRole("button", { name: /^Adjust / })).toHaveCount(0);
  await main.getByRole("button", { name: "View Kavya P" }).click();
  const drawer = page.getByRole("dialog", { name: "Kavya P" });
  await expect(drawer).toContainText("Read only.");
  await expect(drawer.getByRole("button", { name: /^End assignment/ })).toHaveCount(0);
});