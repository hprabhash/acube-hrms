import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Onboarding (HR-006; IMP-122; Onboarding.dc.html) at every size and theme: HR's pipeline with a
// joiner at every stage and a very long name, the record sheet, the "Add a new joiner" drawer and
// its checks, the "New joiner's view" preview, and the joiner's own checklist with Onboarding in
// their menu. Layout and accessibility over e2e/mock-api.mjs data; behaviour is covered by the
// component tests and the real-API journey.
const EVIDENCE = "../../.project/implementation/evidence/onboarding";

test("HR's onboarding", async ({ page }, info) => {
  test.setTimeout(120_000);
  await signInAs(page, "e2e-onb");
  await page.goto("/hr/onboarding");
  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: "Joining calendar" }).getByRole("button", { name: "Aditi Kulkarni" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Onboarding at a glance" })).toContainText("Joining in December");
  await expect(main.getByRole("region", { name: "Needs your attention" }).getByRole("button", { name: "Remind Rahul Menon" })).toBeVisible();
  await expect(main.getByRole("region", { name: "Documents" }).getByRole("button", { name: "Meenakshi Sundaram Ramachandran Venkataraghavan" })).toBeVisible();
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").locator('a[href="/hr/onboarding"]')).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr.png`, fullPage: true });

  // The record sheet.
  await main.getByRole("region", { name: "Pipeline" }).getByRole("button", { name: "Rahul Menon" }).click();
  const sheet = page.getByRole("dialog", { name: "Rahul Menon" });
  await expect(sheet.getByRole("list", { name: "Stages" })).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByRole("button", { name: "Move to next stage" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr-sheet.png` });
  await sheet.getByRole("tab", { name: "Details" }).click();
  await expect(sheet.getByText("₹9,00,000")).toBeVisible();
  await expectClean(page);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  // The add drawer and its checks, submitted from the keyboard.
  await main.getByRole("button", { name: "Add new joiner" }).click();
  const form = page.getByRole("dialog", { name: "Add a new joiner" });
  await expect(form.getByRole("radiogroup", { name: "Branch" })).toBeVisible({ timeout: 15_000 });
  await form.getByLabel(/^First name/).press("Enter");
  await expect(form.getByText("First name is required.")).toBeVisible();
  await expect(form.getByLabel(/^First name/)).toBeFocused();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr-form.png` });
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();

  // The new joiner's view, previewing a chosen joiner.
  await main.getByRole("tab", { name: "New joiner's view" }).click();
  await expect(main.getByRole("region", { name: "Aditi Kulkarni's checklist" })).toBeVisible({ timeout: 15_000 });
  await main.getByLabel("Joiner", { exact: true }).selectOption({ label: "Rahul Menon" });
  await expect(main.getByRole("region", { name: "Rahul Menon's checklist" })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr-preview.png`, fullPage: true });
});

test("the joiner's own checklist", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-joiner");
  await page.goto("/onboarding");
  const main = page.getByRole("main");
  const list = main.getByRole("region", { name: "Your checklist" });
  await expect(list.getByRole("checkbox", { name: "Release letter from previous employer" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Your people" })).toContainText("Karthik Raman");
  await expect(main.getByRole("region", { name: "Day one" })).toContainText("HR induction");
  // Onboarding shows in My records only while joining.
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").locator('a[href="/onboarding"]')).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-joiner.png`, fullPage: true });
});

test("no Onboarding in the menu for someone not joining", async ({ page }, info) => {
  test.skip(!info.project.name.startsWith("desktop"), "The sidebar shows at desktop size.");
  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile");
  await expect(page.getByRole("navigation").getByRole("link", { name: "My profile" })).toBeVisible({ timeout: 15_000 });
  // The sidebar has asked whether they are joining (the mock answers 404 for them).
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("navigation").locator('a[href="/onboarding"]')).toHaveCount(0);
});

// Z-52d (KL-121): Onboarding › Settings from the pipeline's header, for an all-branch manager.
test("onboarding settings", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-onb");
  await page.goto("/hr/onboarding");
  const main = page.getByRole("main");
  await main.getByRole("link", { name: "Settings" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Onboarding settings" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Status and readiness" }).getByLabel("Behind within (days to joining)")).toHaveValue("14");
  await expect(main.getByRole("region", { name: "Checklist template" }).getByLabel("Title").nth(1)).toHaveValue(/engineering onboarding handbook/);
  await expect(main.getByRole("region", { name: "Day-one agenda" }).getByRole("button", { name: "Add an entry" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Save onboarding settings" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
});
