import { expect, test, type Page } from "@playwright/test";

// The project dashboard against the real API (12-04; PRJ-005; IMP-131, IMP-132): a reader with
// all-branch projects.master.view (Hema HR, seeded by apitest.SeedBrowser) opens it from the
// menu, reads the week with its settings' source, moves a week back and forward, and follows the
// approvals link. Project scope, the aggregates and another company's isolation are covered by
// the Go integration tests (TestPmDashboard, TestProjectSettings). Synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";
const hr = (project: string) => (project.startsWith("desktop") ? "hr@tenant-a.example" : "hr@tenant-b.example");

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("a project reader opens the dashboard, changes week and goes to approvals", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signIn(page, hr(info.project.name));
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  await page.goto("/pm");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Team timesheets" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: /^Figures for / })).toContainText("Assigned employees");
  await expect(main.getByText(/Provisional default \(IMP-131, owner directive 2026-12-13\)/)).toBeVisible();
  const util = main.getByRole("heading", { level: 2, name: /^Weekly team utilisation · / });
  const before = await util.textContent();
  // The last complete week is the default, so this week is one step forward.
  await main.getByRole("button", { name: "Previous week" }).click();
  await expect(util).not.toHaveText(before ?? "", { timeout: 15_000 });
  await main.getByRole("button", { name: "Next week" }).click();
  await expect(util).toHaveText(before ?? "", { timeout: 15_000 });
  await main.getByRole("button", { name: "Next week" }).click();
  await expect(main.getByRole("button", { name: "Next week" })).toBeDisabled({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Approval trend · last 6 weeks" }).getByRole("img")).toHaveAttribute("aria-label", /^Submitted and approved hours per week: /);
  await main.getByRole("link", { name: "Open approvals" }).last().click();
  await expect(page).toHaveURL(/\/team\/approvals$/, { timeout: 15_000 });
});
