import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Leave, the approvals inbox, leave policy and an employee's leave at every size and theme
// (07-01, 05-01, 06-03): layout and accessibility over e2e/mock-api.mjs data with worst-case
// names and reasons. Behaviour runs against the real API in e2e/real-api/leave.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s10";

test("my leave", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/leave");
  const main = page.getByRole("main");
  await expect(main.getByRole("list", { name: "Balances for 2026" })).toContainText("Earned leave", { timeout: 15_000 });
  await expect(main.getByRole("table")).toContainText("Release day for the Northwind portal");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-leave.png`, fullPage: true });
});

test("the approvals inbox", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/team/approvals");
  const list = page.getByRole("list", { name: "Waiting for your decision" });
  await expect(list).toContainText("Meenakshi Sundaram Ramachandran Venkataraghavan", { timeout: 15_000 });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-approvals.png`, fullPage: true });
  await list.getByRole("button", { name: /^Reject Meena Krishnan/ }).click();
  await expect(page.getByRole("dialog", { name: "Reject request" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reject.png` });
});

test("leave policy", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/leave");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Leave types" })).toContainText("Compensatory off (retired)", { timeout: 15_000 });
  await expect(main.getByRole("group", { name: "Weekly off days" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-policy.png`, fullPage: true });
});

test("leave pages refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/leave");
  await expect(page.getByRole("main")).toContainText("You don't have access to leave policy");
  await page.goto("/team/approvals");
  await expect(page.getByRole("main")).toContainText("You don't have access to approvals");
});
