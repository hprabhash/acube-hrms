import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The attendance policy (UX-C-032; owner decision D-82) at every size and theme: Read policy and Download
// policy in the HR and employee attendance headers, and HR's choice in Shifts & rules. Layout and
// accessibility over e2e/mock-api.mjs data; behaviour is covered by the component tests and the API's
// integration tests.
const EVIDENCE = "../../.project/implementation/evidence/attendance-policy";

test("The attendance policy in the attendance headers and in Shifts & rules", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/attendance?tab=shifts");
  const main = page.getByRole("main");
  await expect(main.getByRole("button", { name: "Download policy: Leave policy, the attendance policy, as a PDF" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("link", { name: "Read policy: Leave policy, the attendance policy" })).toHaveAttribute("href", /\/policies\?document=0190a0a0-0000-7000-8000-000000000d02$/);
  const setting = main.getByRole("region", { name: "Attendance policy" });
  // The mock locks the attendance area, so the choice reads only.
  await expect(setting).toContainText("Leave policy");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr.png` });
  await setting.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-setting.png` });
});

test("The attendance policy on My attendance", async ({ page }, info) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/attendance");
  const main = page.getByRole("main");
  await expect(main.getByRole("button", { name: "Download policy: Leave policy, the attendance policy, as a PDF" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("link", { name: "Read policy: Leave policy, the attendance policy" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-mine.png` });
});
