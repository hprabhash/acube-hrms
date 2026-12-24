import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Education and previous employment (HR-016, IMP-383) at every size: the caller's own, read-only, on
// My profile › Education with "Ask HR to change", and HR's Education tab with the add dialogs.
// Layout and accessibility over e2e/mock-api.mjs data; behaviour is covered by the component tests
// and the API's integration tests. Fictional people only.
const EVIDENCE = "../../.project/implementation/evidence/education";
const ID = "0190a0a0-0000-7000-8000-000000000802";

test("my education and previous employment", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile/education");
  await expect(page.getByRole("link", { name: "Education" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("region", { name: "Education" }).getByText("B.E. Computer Science")).toBeVisible({ timeout: 15_000 });
  const jobs = page.getByRole("region", { name: "Previous employment" });
  await expect(jobs.getByText("Career growth")).toBeVisible();
  await expect(jobs.getByText("11 years 5 months")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add qualification" })).toHaveCount(0);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-mine.png`, fullPage: true });
  await page.getByRole("button", { name: "Ask HR to change" }).click();
  await expect(page.getByRole("dialog", { name: "Ask HR to change" })).toBeVisible();
  await expectClean(page);
});

test("HR's Education tab", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto(`/hr/employees/${ID}`);
  await page.getByRole("tab", { name: "Education" }).click({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Change MCA" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("No previous employment recorded.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr.png`, fullPage: true });
  await page.getByRole("button", { name: "Add previous employment" }).click();
  await expect(page.getByRole("dialog", { name: "Add a previous employment" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-add-employment.png`, fullPage: true });
});
