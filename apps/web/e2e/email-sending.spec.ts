import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Admin › Integrations › Email sending (IMP-172; owner decision 2026-12-16 item 20) at every size and
// theme: the status, the test email, the switch and the sender, with the payslip note. Layout and
// accessibility over e2e/mock-api.mjs data; behaviour is covered by the component tests and the
// real-API journey (e2e/real-api/email-sending.spec.ts), which sends only to an in-process sink.
const EVIDENCE = "../../.project/implementation/evidence/integrations";

test("the email sending tab", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/integrations/email-sending");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2, name: "Email sending" })).toBeVisible({ timeout: 15_000 });
  await expect(main).toContainText("Turned off");
  await expect(main).toContainText("Payslips are never emailed");
  await expect(main).toContainText("Last test: Accepted by the server");
  await expect(main.getByRole("switch", { name: "Send notification emails" })).toHaveAttribute("aria-checked", "false");
  await expect(main.getByRole("switch", { name: "Send notification emails" })).toBeEnabled();
  await expect(main.getByRole("button", { name: /Send test email/ })).toBeVisible();
  await expect(main.getByLabel("From address")).toHaveValue("people.operations.and.payroll.team@mail.tidewater-coastal-engineering.example");
  await expect(main.getByRole("navigation", { name: "Integrations sections" }).getByRole("link", { name: "Email sending" })).toHaveAttribute("aria-current", "page");
  await expect(main).not.toContainText("smtp.");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-email-sending.png`, fullPage: true });
});

test("email sending refuses people without all-branch settings access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/admin/integrations/email-sending");
  await expect(page.getByRole("main")).toContainText("You don't have access to email sending");
});
