import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Family members and nominations (Z-22c, IMP-251) at every size and theme: HR's Family tab with a long
// name, a minor with a guardian and a nomination to verify; the caller's own on My profile › Family
// with the add-member and nominee dialogs. Layout and accessibility over e2e/mock-api.mjs data;
// behaviour is covered by the component tests and the API's integration tests. Fictional people only.
const EVIDENCE = "../../.project/implementation/evidence/family";
const ID = "0190a0a0-0000-7000-8000-000000000802";

test("HR's Family tab: members, nominees with a guardian, and Verify", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto(`/hr/employees/${ID}`);
  await page.getByRole("tab", { name: "Family" }).click({ timeout: 15_000 });
  const members = page.getByRole("region", { name: "Family members" });
  await expect(members.getByText("Anika Lakshmi · Child")).toBeVisible({ timeout: 15_000 });
  const nominations = page.getByRole("region", { name: "Nominations" });
  await expect(nominations).toContainText("under 18, guardian Venkatanarasimharajuvaripeta Lakshmi Narayanan (Father)");
  await expect(nominations.getByRole("button", { name: "Verify Gratuity nomination" })).toBeVisible();
  await expect(nominations.getByRole("button", { name: "Verify EPF nomination" })).toHaveCount(0);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr.png`, fullPage: true });
});

test("my family: add a member and choose nominees", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile/family");
  await expect(page.getByRole("link", { name: "Family" })).toHaveAttribute("aria-current", "page");
  const members = page.getByRole("region", { name: "Family members" });
  await expect(members.getByText("Arun Kumar · Spouse")).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-mine.png`, fullPage: true });
  await members.getByRole("button", { name: "Add a family member" }).click();
  const add = page.getByRole("dialog", { name: "Add a family member" });
  await add.getByRole("button", { name: "Add member" }).click();
  await expect(add.getByText("Enter the full name.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-add-member.png`, fullPage: true });
  await add.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Add EPF nominees" }).click();
  const nominate = page.getByRole("dialog", { name: "EPF nominees" });
  await nominate.getByRole("button", { name: "Add a nominee" }).click();
  await nominate.getByLabel("Share %, nominee 1").fill("60");
  await nominate.getByLabel("Family member, nominee 1").selectOption({ label: "Arun Kumar (spouse)" });
  await nominate.getByRole("button", { name: "Save nominees" }).click();
  await expect(nominate.getByText("The shares add up to 60%. They must add up to 100%.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-nominees.png`, fullPage: true });
});
