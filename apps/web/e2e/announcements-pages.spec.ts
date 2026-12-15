import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Announcements (HR-013; IMP-116; Announcements.dc.html) at every size and theme: HR's list with
// posts in every state, the "New announcement" drawer and its checks, everyone's reader with
// pinned and unread posts, and the pinned card on the dashboard. Layout and accessibility over
// e2e/mock-api.mjs data with a very long title and branch name; behaviour is covered by the
// component tests and the real-API journey.
const EVIDENCE = "../../.project/implementation/evidence/announcements";

test("HR's announcements", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-hr");
  await page.goto("/hr/announcements");
  const main = page.getByRole("main");
  await expect(main.getByRole("article", { name: "2027 holiday calendar is out" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("article", { name: "Engineering all-hands in January" }).getByRole("button", { name: "Edit Engineering all-hands in January" })).toBeVisible();
  await expect(main.getByRole("radiogroup", { name: "Status" })).toBeVisible();
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").locator('a[href="/hr/announcements"]')).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr.png`, fullPage: true });

  await main.getByRole("button", { name: "New announcement" }).click();
  const form = page.getByRole("dialog", { name: "New announcement" });
  await expect(form.getByRole("radio", { name: "Coimbatore" })).toBeVisible({ timeout: 15_000 });
  await form.getByRole("radio", { name: "A department" }).click();
  await form.getByRole("radio", { name: "Schedule" }).click();
  await expect(form.getByLabel(/^Date and time/)).toBeVisible();
  // Submitted from the keyboard, as the reimbursement form's check is.
  await form.getByLabel(/^Title/).press("Enter");
  await expect(form.getByText("Title is required.")).toBeVisible();
  await expect(form.getByText("Choose a department.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr-form.png` });
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
});

test("everyone's announcements and the dashboard card", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/announcements");
  const main = page.getByRole("main");
  const read = main.getByRole("article", { name: /^Updated work-from-home guidelines/ });
  await expect(read).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("2 unread")).toBeVisible();
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").getByRole("link", { name: "Announcements 2 unread" })).toBeVisible({ timeout: 15_000 });
  // A post already read opens without recording anything.
  await read.getByRole("button", { name: /^Updated work-from-home guidelines/ }).click();
  await expect(read.getByRole("button", { name: /^Updated work-from-home guidelines/ })).toHaveAttribute("aria-expanded", "true");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reader.png`, fullPage: true });

  await page.goto("/");
  const card = main.getByRole("region", { name: "Pinned announcements" });
  await expect(card.getByRole("link", { name: "2027 holiday calendar is out" })).toBeVisible({ timeout: 15_000 });
  await card.scrollIntoViewIfNeeded();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-dashboard.png`, fullPage: true });
});
