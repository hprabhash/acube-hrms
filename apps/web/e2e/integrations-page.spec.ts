import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Admin › Integrations (IMP-151; Integrations.dc.html L1161-1184) at every size and theme: the
// card grid with the true states (nothing "Connected"), the not-available cards with their
// reason and source, the Google switch, and the Email templates tab with Send test. Layout and
// accessibility over e2e/mock-api.mjs data; behaviour is covered by the component tests and the
// real-API journey (e2e/real-api/integrations.spec.ts).
const EVIDENCE = "../../.project/implementation/evidence/integrations";

test("the integrations catalogue and the email templates tab", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/integrations");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Integrations" })).toBeVisible({ timeout: 15_000 });
  const google = main.getByRole("article", { name: "Google sign-in" });
  await expect(google.getByRole("switch", { name: "Allow Google sign-in" })).toHaveAttribute("aria-checked", "true", { timeout: 15_000 });
  await expect(main.getByRole("article")).toHaveCount(10);
  const teams = main.getByRole("article", { name: "Microsoft Teams" });
  await expect(teams).toContainText("Not available");
  await expect(teams).toContainText("Owner decision 2026-12-16 (item 20)");
  await expect(main).not.toContainText("Connected");
  await expect(main.getByRole("link", { name: "Email templates" }).first()).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-integrations.png`, fullPage: true });

  await main.getByRole("navigation", { name: "Integrations sections" }).getByRole("link", { name: "Email templates" }).click();
  await expect(page).toHaveURL(/\/admin\/integrations\/email-templates$/);
  const library = main.getByRole("navigation", { name: "Email templates" });
  await expect(library.getByText("8 of 9 emails on")).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("button", { name: "Send test" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-email-templates.png`, fullPage: true });
});

test("the old email templates address leads to the new place", async ({ page }) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/settings/email-templates");
  await expect(page).toHaveURL(/\/admin\/integrations\/email-templates$/);
});

test("integrations refuse people without all-branch settings access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/admin/integrations");
  await expect(page.getByRole("main")).toContainText("You don't have access to integrations");
});