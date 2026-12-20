import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Z-13 (KL-68; 16-03-c1 states 2 and 3): a person whose role requires two-step and who has
// not set it up is prompted on every page, and the prompt leads to the set-up page. The
// set-up itself (QR code, key, code, recovery codes) is covered by the unit tests and the
// real-API journey; the mock answers reads only.
const EVIDENCE = "../../.project/implementation/evidence/z13";

test("the two-step prompt and the set-up page", async ({ page }, info) => {
  await signInAs(page, "e2e-unenrolled");
  await page.goto("/");
  const prompt = page.getByRole("region", { name: "Set up two-step verification" });
  await expect(prompt).toContainText("Your role needs it before you can use administrator, HR or payroll features.", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-prompt.png`, fullPage: true });
  await prompt.getByRole("link", { name: "Set it up now" }).click();
  await expect(page).toHaveURL(/\/setup\/two-step$/);
  await expect(page.getByRole("heading", { name: "Set up two-step verification" })).toBeVisible();
  await expect(page.getByText("Your role needs it before you can use administrator, HR or payroll features.")).toBeVisible();
});

test("no prompt, and no set-up page, for someone who doesn't need it", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/");
  await expect(page.getByRole("main")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Set up two-step verification" })).toHaveCount(0);
  await page.goto("/setup/two-step");
  await expect(page).toHaveURL(/\/$/);
});
