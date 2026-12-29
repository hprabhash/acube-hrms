import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Payroll › Settings › Statutory rules (Z-20; owner decision D-10) at every size and theme: the
// component tabs, each rule in force with its source and reliability, "Owner-approved; awaiting
// adviser confirmation", a state's professional tax, and the new-version form's own checks; the
// refusal for people without access. Layout and accessibility over e2e/mock-api.mjs data (which
// answers GET only); saving and confirming are covered by the component tests, the API's integration
// tests and e2e/real-api/statutory-rules.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/z20";

test("Payroll › Settings › Statutory rules", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-payroll");
  await page.goto("/payroll/settings");
  await page.getByRole("main").getByRole("link", { name: "Statutory rules" }).click();
  await expect(page).toHaveURL(/\/payroll\/settings\/statutory-rules$/);
  const main = page.getByRole("main");
  await expect(main.getByRole("note", { name: "About these rules" })).toContainText("A payroll adviser confirms and locks each one", { timeout: 15_000 });
  const panel = main.getByRole("tabpanel");
  await expect(panel.getByRole("heading", { name: "Employees' Provident Fund (EPF)" })).toBeVisible();
  await expect(panel.getByText("Owner-approved; awaiting adviser confirmation").first()).toBeVisible();
  await expect(panel).toContainText("Employee contribution");
  await expect(panel).toContainText("12.00%");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-epf.png`, fullPage: true });

  await main.getByRole("tab", { name: "Professional tax" }).click();
  await panel.getByLabel("State").selectOption("pt:KA");
  await expect(panel.getByRole("heading", { name: "Professional tax, Karnataka" })).toBeVisible();
  // UX-D-038 (D-80 (10)): the due dates, professional tax per state empty.
  await main.getByRole("tab", { name: "Due dates" }).click();
  await expect(panel.getByRole("heading", { name: "Statutory due dates" })).toBeVisible();
  await expect(panel).toContainText("None set: Karnataka keeps its s.6A rule; other states have no due date");
  await main.getByRole("tab", { name: "Income tax" }).click();
  await expect(panel.getByRole("heading", { name: "Income tax (TDS on salary)" })).toBeVisible();
  await expect(panel).toContainText("New regime: Standard deduction");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-tax.png`, fullPage: true });

  // The new-version form starts from the values in force and checks them before anything is sent.
  await main.getByRole("tab", { name: "ESI" }).click();
  await panel.getByRole("button", { name: "Add a version" }).click();
  const dialog = page.getByRole("dialog", { name: "New version: Employees' State Insurance (ESI)" });
  await expect(dialog.getByLabel("From")).toHaveValue("2026-12-01");
  await expect(dialog.getByLabel("Wage ceiling (₹)", { exact: true })).toHaveValue("21000.00");
  await dialog.getByLabel("Wage ceiling (₹)", { exact: true }).fill("21,000");
  await dialog.getByRole("button", { name: "Save version" }).click();
  await expect(dialog.getByText("Enter rupees, like 21000.00.")).toBeVisible();
  await expect(dialog.getByText("Say where the value comes from.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-new-version.png`, fullPage: true });
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // KL-153: the statutory file formats, each awaiting the adviser; read-only to the payroll person.
  await main.getByRole("tab", { name: "File formats" }).click();
  const formats = panel.getByRole("listitem");
  await expect(formats).toHaveCount(5);
  await expect(formats.first()).toContainText("EPFO ECR 2.0, regular return, member lines");
  await expect(formats.first()).toContainText("Owner-approved; awaiting adviser confirmation");
  await expect(panel.getByRole("button")).toHaveCount(0);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-formats.png`, fullPage: true });
});

test("Statutory rules are refused without the permission", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/payroll/settings/statutory-rules");
  await expect(page.getByRole("main").getByRole("heading", { name: "You don't have access to statutory rules" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("main").getByRole("tablist")).toHaveCount(0);
});
