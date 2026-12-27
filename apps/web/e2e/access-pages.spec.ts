import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Users & roles at every size and theme (04-01 to 04-03): layout and accessibility over
// e2e/mock-api.mjs data with worst-case names. Behaviour runs against the real API in
// e2e/real-api/access.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s3";
const LONG = "Meenakshi Sundaram Ramachandran Venkataraghavan";

test("the roles and permissions tab", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/users?tab=roles");
  const main = page.getByRole("main");
  await main.getByRole("list", { name: "Roles" }).getByRole("button", { name: /HR/ }).click({ timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Permissions in the HR role" })).toBeVisible();
  // UX-B-033: the live count on Signed in now, and Invite user beside the title.
  const tabs = main.getByRole("navigation", { name: "Users and roles sections" });
  await expect(tabs.getByRole("link", { name: /Signed in now/ })).toContainText(/\d/);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-roles.png`, fullPage: true });
  await main.getByRole("button", { name: "Invite user" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite a user" });
  await expect(dialog.getByLabel("Find a person")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-invite-user.png` });
});

test("the people tab and a person's access", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/users?tab=people");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "People list" })).toContainText("சுப்பிரமணியம்", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-people.png`, fullPage: true });
  await main.getByRole("button", { name: `Open ${LONG}` }).click();
  const panel = main.getByRole("region", { name: `${LONG}'s access` });
  await expect(panel.getByRole("table", { name: "Effective permissions" })).toContainText("Bengaluru Koramangala innovation and delivery centre");
  // KL-116 part 2 (04-07): an open suspension request about them, shown to their restricted set.
  await expect(panel.getByRole("region", { name: "Suspension request" })).toContainText("Hostile or compromised account");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-person.png`, fullPage: true });
});

test("the grant dialog fits", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/users?tab=people");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: `Open ${LONG}` }).click({ timeout: 15_000 });
  await main.getByRole("region", { name: `${LONG}'s access` }).getByRole("button", { name: "Grant role" }).click();
  const dialog = page.getByRole("dialog", { name: "Grant a role" });
  await dialog.getByLabel("Role").selectOption({ label: "Project manager and delivery lead for client engagements · version 3" });
  await dialog.getByRole("radio", { name: /Selected branches/ }).check();
  await expect(dialog.getByRole("checkbox", { name: "Coimbatore" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-grant.png` });
});

test("without the permission, the page says so", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/admin/users");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("You don't have access to users and roles");
  await expectClean(page);
});

test("the signed in now tab (IMP-216)", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/users?tab=sessions");
  const table = page.getByRole("main").getByRole("table", { name: "Signed in now" });
  await expect(table).toContainText(LONG, { timeout: 15_000 });
  await expect(table).toContainText("This session");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-sessions.png`, fullPage: true });
});

// IMP-224: "Sign everyone out" asks first, saying it includes you; the dialog fits.
test("sign everyone out asks first", async ({ page }) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/users?tab=sessions");
  await page.getByRole("main").getByRole("button", { name: "Sign everyone out" }).click({ timeout: 15_000 });
  const dialog = page.getByRole("dialog", { name: "Sign everyone out?" });
  await expect(dialog).toContainText("including yours");
  await expectClean(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
});

// Custom roles (D-02b, Z-12): marked custom or retired, with their description and two-step; the
// New custom role dialog. Creating, changing and retiring are covered by the unit tests and the
// real-API journey; the mock answers reads only.
test("custom roles in the roles tab", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/users?tab=roles");
  const main = page.getByRole("main");
  const list = main.getByRole("list", { name: "Roles" });
  await expect(list.getByRole("listitem").last()).toContainText("Contract recruiter", { timeout: 15_000 });
  await expect(list.getByRole("listitem").last()).toContainText("Retired");
  await list.getByRole("button", { name: /Delivery lead, Chennai/ }).click();
  const role = main.getByRole("region", { name: "Delivery lead, Chennai", exact: true });
  await expect(role).toContainText("Custom");
  await expect(role).toContainText("Two-step required");
  await expect(role).toContainText("Leads client delivery for the Chennai accounts");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-custom-role.png`, fullPage: true });
  await main.getByRole("button", { name: "New custom role" }).click();
  const dialog = page.getByRole("dialog", { name: "New custom role" });
  await expect(dialog.getByLabel("Start from")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-new-role.png`, fullPage: true });
});

// KL-116 (IMP-389; design 04-06): a fulfilled second-administrator request, waiting for the person.
test("the second administrator tab (KL-116)", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/users?tab=second-admin");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Request status" })).toBeVisible({ timeout: 15_000 });
  await expect(main).toContainText("Fulfilled by the platform team");
  await expect(main).toContainText("Invitation expires 6 Dec 2026");
  expect(await page.evaluate(() => document.documentElement.scrollWidth), "no sideways scroll").toBeLessThanOrEqual(page.viewportSize()!.width);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-second-admin.png`, fullPage: true });
});
