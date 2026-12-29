import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Help desk (HELP-001; IMP-118; Tickets.dc.html) at every size and theme: the requester's KPIs,
// topics and tickets in every status and category with a very long subject, the "Raise a ticket"
// drawer and its checks, the record sheet with a question to answer; the handler's queue with every
// SLA state, the sheet's actions and history; and the settings. Layout and accessibility over
// e2e/mock-api.mjs data; behaviour is covered by the component tests and the real-API journey.
const EVIDENCE = "../../.project/implementation/evidence/helpdesk";

test("the requester's help desk", async ({ page }, info) => {
  test.setTimeout(120_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/helpdesk");
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "My tickets" });
  await expect(table.getByRole("button", { name: "Open HD-2026-0101" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Help desk at a glance" })).toContainText("Waiting on you");
  await expect(main.getByRole("region", { name: "What do you need help with?" }).getByRole("button", { name: "Password or account"})).toBeVisible();
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").locator('a[href="/helpdesk"]')).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-requester.png`, fullPage: true });

  // Every status: the resolved and closed ones under All.
  await main.getByRole("radio", { name: /^All/ }).click();
  await expect(table.getByRole("button", { name: "Open HD-2026-0105" })).toBeVisible();
  await expectClean(page);

  // The sheet of a ticket waiting on the requester.
  await table.getByRole("button", { name: "Open HD-2026-0102" }).click();
  const sheet = page.getByRole("dialog", { name: "Payslip shows wrong PT for November" });
  await expect(sheet.getByText("Waiting for your reply")).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByRole("group", { name: "Actions" }).getByRole("button", { name: "Add a reply" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-requester-sheet.png` });
  await sheet.getByRole("tab", { name: /^Conversation/ }).click();
  await expect(sheet.getByRole("article", { name: /Lakshmi Sundaram/ })).toBeVisible();
  await expectClean(page);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  // The raise drawer and its checks, submitted from the keyboard.
  await main.getByRole("button", { name: "Raise a ticket" }).click();
  const form = page.getByRole("dialog", { name: "Raise a ticket" });
  await expect(form.getByRole("radiogroup", { name: /^Team/ })).toBeVisible({ timeout: 15_000 });
  await form.getByLabel(/^Subject/).press("Enter");
  await expect(form.getByText("Subject is required.")).toBeVisible();
  await expect(form.getByLabel(/^Subject/)).toBeFocused();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-requester-form.png` });
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
});

test("a handler's queue", async ({ page }, info) => {
  test.setTimeout(120_000);
  await signInAs(page, "e2e-itdesk");
  await page.goto("/helpdesk/queue");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "IT help desk" })).toBeVisible({ timeout: 15_000 });
  const table = main.getByRole("table", { name: "Ticket queue" });
  await expect(table.getByRole("button", { name: "Open HD-2026-0116" })).toBeVisible({ timeout: 15_000 });
  await expect(table).toContainText("Overdue");
  await expect(table).toContainText("Due soon");
  await expect(main.getByRole("region", { name: "Ticket queue at a glance" })).toContainText("Above 85% of the time allowed");
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").locator('a[href="/helpdesk/queue"]')).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-queue.png`, fullPage: true });

  await main.getByRole("radio", { name: /^All/ }).click();
  await expect(table).toContainText("Missed");
  await expect(table).toContainText("Within SLA");
  await expectClean(page);

  // An unassigned ticket's sheet: the handler's actions, then its history.
  await table.getByRole("button", { name: "Open HD-2026-0111" }).click();
  const sheet = page.getByRole("dialog", { name: "Email not syncing on phone" });
  const actions = sheet.getByRole("group", { name: "Actions" });
  await expect(actions.getByRole("button", { name: "Assign to me" })).toBeVisible({ timeout: 15_000 });
  await expect(actions.getByRole("button", { name: "Resolve" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-queue-sheet.png` });
  await sheet.getByRole("tab", { name: /^Activity/ }).click();
  await expect(sheet.getByRole("list", { name: "Progress" })).toBeVisible();
  await expectClean(page);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

test("the help desk settings", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-itdesk");
  await page.goto("/helpdesk/settings");
  const main = page.getByRole("main");
  await expect(main.getByRole("spinbutton", { name: "Urgent", exact: true })).toHaveValue("4", { timeout: 15_000 });
  await expect(main).toContainText("Provisional default");
  await main.getByRole("spinbutton", { name: "Reopen window" }).fill("0");
  await main.getByRole("button", { name: "Save settings" }).click();
  await expect(main.getByText("Enter whole days from 1 to 90.")).toBeVisible();
  await expect(main.getByRole("spinbutton", { name: "Reopen window" })).toBeFocused();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
});

test("no queue for someone who handles none", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/helpdesk/queue");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
});
