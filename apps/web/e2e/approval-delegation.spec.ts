import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Approval reminders, escalation and delegation (IMP-159) at every size and theme: the inbox's
// Overdue, "Escalated to you" and "For <approver>" marks, the approver's delegations with a long
// name and reason, the delegation dialog, and Admin › Approvals. Layout and accessibility over
// e2e/mock-api.mjs data; behaviour is covered by the component tests and the real-API journey
// (e2e/real-api/approval-delegation.spec.ts).
const EVIDENCE = "../../.project/implementation/evidence/approvals";

test("the inbox's marks, the delegations and the delegation dialog", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/team/approvals");
  const main = page.getByRole("main");
  const list = main.getByRole("list", { name: "Waiting for your decision" });
  // The inbox opens on the first tab with something waiting (Timesheets first, UX-C-018).
  await main.getByRole("button", { name: /^Leave/ }).click({ timeout: 15_000 });
  await expect(list.getByText("Overdue").first()).toBeVisible({ timeout: 15_000 });
  await expect(list.getByText("Escalated to you")).toBeVisible();
  // The third waiting item (a timesheet week) is held by delegation.
  await main.getByRole("button", { name: /^Timesheets/ }).click();
  await expect(list.getByText(/^For Meenakshi/)).toBeVisible();
  const delegations = main.getByRole("list", { name: "Your delegations" });
  await expect(delegations.getByText("Divya Raghunathan decides for you")).toBeVisible();
  await expect(delegations.getByText(/You decide for Meenakshi/)).toBeVisible();
  await expect(delegations.getByRole("button", { name: /Cancel the delegation to Divya Raghunathan/ })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-inbox.png`, fullPage: true });

  await main.getByRole("button", { name: "Delegate approvals" }).click();
  const dialog = page.getByRole("dialog", { name: "Delegate approvals" });
  await expect(dialog.getByLabel("Delegate to")).toBeVisible();
  await dialog.getByRole("button", { name: "Delegate" }).click();
  await expect(dialog.getByText("Choose who decides for you.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-dialog.png`, fullPage: true });
});

test("Admin › Approval settings shows the days with their source", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/approvals");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Approval settings" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel("Remind the approver after (working days)")).toHaveValue("2", { timeout: 15_000 });
  await expect(main.getByLabel("Escalate to HR after (working days)")).toHaveValue("5");
  await expect(main).toContainText("Default set on 16 Dec 2026; provisional");
  // Z-31a (D-21): HR's second step, here on for attendance corrections only.
  const second = main.getByRole("group", { name: "HR's second step" });
  await expect(second.getByRole("checkbox", { name: "HR decides attendance corrections as a second step" })).toBeChecked();
  await expect(second.getByRole("checkbox", { name: "HR decides work from home as a second step" })).not.toBeChecked();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
});

test("approval settings refuse an employee", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/admin/approvals");
  await expect(page.getByRole("main")).toContainText("You don't have access to approval settings");
});
