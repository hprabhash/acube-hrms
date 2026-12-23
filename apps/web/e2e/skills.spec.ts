import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Skills and certifications (Z-41c1, IMP-341) at every size: the caller's own on My profile › Skills
// with a long skill name and the add dialogs, and HR's Skills tab with Verify. Layout and
// accessibility over e2e/mock-api.mjs data; behaviour is covered by the component tests and the
// API's integration tests. Fictional people only.
const EVIDENCE = "../../.project/implementation/evidence/skills";
const ID = "0190a0a0-0000-7000-8000-000000000802";

test("my skills and certifications", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile/skills");
  await expect(page.getByRole("link", { name: "Skills" })).toHaveAttribute("aria-current", "page");
  const skills = page.getByRole("region", { name: "Skills" });
  await expect(skills.getByText("Kubernetes · Advanced")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Certifications" }).getByText("Renew soon", { exact: true })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-mine.png`, fullPage: true });
  await skills.getByRole("button", { name: "Add skill" }).click();
  await expect(page.getByRole("dialog", { name: "Add a skill" })).toBeVisible();
  await expectClean(page);
  await page.keyboard.press("Escape");
  await page.getByRole("region", { name: "Certifications" }).getByRole("button", { name: "Add certification" }).click();
  await expect(page.getByRole("dialog", { name: "Add a certification" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-add-certification.png`, fullPage: true });
});

test("HR's Skills tab with Verify", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto(`/hr/employees/${ID}`);
  await page.getByRole("tab", { name: "Skills" }).click({ timeout: 15_000 });
  const certs = page.getByRole("region", { name: "Certifications" });
  await expect(certs.getByRole("button", { name: "Verify AWS Solutions Architect – Associate" })).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr.png`, fullPage: true });
});

test("HR's records settings: the certification reminder days", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr/employees/settings");
  await expect(page.getByLabel("Remind this many days before a certification expires")).toHaveValue("60", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
});
