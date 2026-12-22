import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Appraisals (IMP-183) at every size and theme: the employee's appraisal with the stage strip and the
// self-review form, the appraiser's team reviews, HR's cycles, one cycle's progress with the sign-off
// dialog, the settings, and the refusal for people without access. Layout and accessibility over
// e2e/mock-api.mjs data; behaviour is covered by the component tests and the API's integration tests.
// Fictional data only.
const EVIDENCE = "../../.project/implementation/evidence/appraisals";
const CYCLE = "0190a0a0-0000-7000-8000-00000000a7c1";

test("the employee: the stage and the self-review", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/appraisals");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Appraisal 2026" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("list", { name: "Appraisal stages" })).toBeVisible();
  await expect(main.getByLabel("Your self-review")).toBeVisible();
  // Z-39c (KL-166): the saved draft comes back, and another can be saved.
  await expect(main.getByLabel("Your self-review")).toHaveValue(/still to add the payroll work/);
  await expect(main.getByText(/Draft saved 22 Dec 2026/)).toBeVisible();
  await expect(main.getByRole("button", { name: "Save draft" })).toBeEnabled();
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("link", { name: "Appraisals", exact: true })).toHaveAttribute("href", "/appraisals");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-mine.png`, fullPage: true });
});

test("the appraiser: team reviews and the rating dialog", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-manager");
  await page.goto("/appraisals/team");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Your team's reviews" })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-team.png`, fullPage: true });
  await main.getByRole("button", { name: /^Rate / }).first().click();
  await expect(page.getByRole("dialog")).toContainText("Self-review");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-rate.png`, fullPage: true });
});

test("HR: cycles, progress, sign-off and settings", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-hr");
  await page.goto("/hr/appraisals");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: /Appraisal 2026/ })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr.png`, fullPage: true });

  await page.goto(`/hr/appraisals/${CYCLE}`);
  await expect(main.getByRole("heading", { name: /Cycle progress/ })).toBeVisible({ timeout: 15_000 });
  // Z-39a (D-31): probation and notice marked, HR's reason shown, and the remove and add actions.
  const table = main.getByRole("region", { name: "Appraisals table" });
  await expect(table.getByText("Probation", { exact: true })).toBeVisible();
  await expect(table.getByText("Serving notice", { exact: true })).toBeVisible();
  await expect(table.getByText(/Added by HR: Serving notice until March/)).toBeVisible();
  await expect(main.getByText(/Minimum service 90 days/)).toBeVisible();
  // Z-39b (KL-166): the reminders, HR's and the automatic ones.
  const reminders = main.getByRole("region", { name: "Reminders" });
  await expect(reminders.getByText(/Reminded automatically on 18 Dec 2026/)).toBeVisible();
  await expect(reminders.getByRole("button", { name: "Remind appraisers" })).toBeEnabled();
  await table.getByRole("button", { name: "Remove Divya Natarajan from the cycle" }).click();
  await expect(page.getByRole("dialog").getByLabel("Reason")).toBeVisible();
  await page.keyboard.press("Escape");
  await main.getByRole("button", { name: "Add someone" }).click();
  await expect(page.getByRole("dialog").getByLabel("Reason")).toBeVisible();
  await page.keyboard.press("Escape");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-cycle.png`, fullPage: true });
  await main.getByRole("button", { name: /^Review and sign off / }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Sign off" })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-sign-off.png`, fullPage: true });
  await page.keyboard.press("Escape");

  await page.goto("/hr/appraisals/settings");
  await expect(main.getByText("Provisional", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel("Point 1")).toBeVisible();
  await expect(main.getByLabel("Minimum service (days)")).toHaveValue("90");
  await expect(main.getByLabel("Reminder (days before each due date)")).toHaveValue("3"); // Z-39b
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
});

test("HR's appraisals refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/appraisals");
  await expect(page.getByRole("main")).toContainText("You don't have access to managing appraisals");
});
