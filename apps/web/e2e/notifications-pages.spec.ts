import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Notifications (IMP-136; Notifications.dc.html, Main.dc.html, Settings.dc.html,
// Integrations.dc.html) at every size and theme: the bell with the real count, the page with
// every category, many unread and the longest titles, a filter tab, the dashboard card, the
// profile preferences, and the company's settings and email templates. Layout and accessibility
// over e2e/mock-api.mjs data; behaviour is covered by the component tests and the real-API
// journey (e2e/real-api/notifications.spec.ts).
const EVIDENCE = "../../.project/implementation/evidence/notifications";

test("the bell, the notifications page and a filter", async ({ page }, info) => {
  test.setTimeout(90_000);
  // The mock dates its notifications from today at 12:30 (cp9: a run after midnight moved Today's into Yesterday).
  const noon = new Date();
  noon.setHours(12, 30, 0, 0);
  await page.clock.setFixedTime(noon);
  await signInAs(page, "e2e-employee");
  await page.goto("/");
  const bell = page.getByRole("link", { name: "Notifications, 128 unread" });
  await expect(bell).toBeVisible({ timeout: 15_000 });
  const card = page.getByRole("region", { name: "Recent notifications" });
  await expect(card.getByText("Last 7 days")).toBeVisible();
  await expect(card.getByRole("link", { name: "A leave request is waiting for your decision" })).toBeVisible({ timeout: 15_000 });
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-dashboard.png`, fullPage: true });

  await bell.click();
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible({ timeout: 15_000 });
  const panel = main.getByRole("tabpanel");
  await expect(panel.getByRole("list", { name: "Today" })).toContainText("Meenakshi Sundaram", { timeout: 15_000 });
  await expect(panel.getByRole("list", { name: "Yesterday" })).toBeVisible();
  await expect(panel.getByRole("list", { name: "Earlier" })).toBeVisible();
  await expect(main.getByRole("tab", { name: /^Unread/ })).toContainText("128");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-page.png`, fullPage: true });

  await main.getByRole("tab", { name: "Help desk" }).click();
  await expect(panel.getByText("Your ticket HD-2026-0042 was resolved")).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByText("A new announcement is published")).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Mark all as read in Help desk" })).toBeEnabled();
  await expectClean(page);
});

test("my notification preferences", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile/notifications");
  const table = page.getByRole("table", { name: "Notification preferences" });
  await expect(table.getByRole("switch", { name: "Announcements, email" })).toHaveAttribute("aria-checked", "false", { timeout: 15_000 });
  await expect(table.getByRole("switch", { name: "Security and sign-in, email" })).toBeDisabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-preferences.png`, fullPage: true });
});

test("the company's notification settings and email templates", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/settings/notifications");
  const main = page.getByRole("main");
  await expect(main.getByRole("switch", { name: "Email for Help desk" })).toHaveAttribute("aria-checked", "false", { timeout: 15_000 });
  await expect(main.getByRole("group", { name: /Outgoing email/ })).toContainText("Console (demo)");
  await expect(main).not.toContainText("Connected");
  // Z-40e1 (D-30 (2)): the company's switch for scheduled report attachments.
  await expect(main.getByRole("switch", { name: "Attach files to scheduled report emails" })).toHaveAttribute("aria-checked", "true");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });

  await main.getByRole("link", { name: "Edit email templates" }).click();
  const library = main.getByRole("navigation", { name: "Email templates" });
  await expect(library.getByText("8 of 9 emails on")).toBeVisible({ timeout: 15_000 });
  await library.getByRole("button", { name: /Payslip ready/ }).click();
  const editor = main.getByRole("region", { name: "Payslip ready" });
  await expect(editor.getByRole("tabpanel", { name: "Preview" })).toContainText("Your payslip from ATS Technologies is ready, Divya");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-templates.png`, fullPage: true });

  await editor.getByRole("tab", { name: "Edit" }).click();
  await editor.getByRole("textbox", { name: "Subject" }).fill("Your {net_pay} is ready");
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor.getByText("Use only the placeholders {first_name}, {company} and {link}.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-template-edit.png`, fullPage: true });
});

test("notification settings refuse people without all-branch settings access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/admin/settings/email-templates");
  await expect(page.getByRole("main")).toContainText("You don't have access to email templates");
});
