import { expect, test, type Page } from "@playwright/test";

// Users & roles against the real API (04-01 to 04-03; AUTH-013, RBAC-001 to RBAC-006): an
// administrator reads the roles, finds a colleague, grants Project manager for one branch, is
// refused a role whose permissions they may not assign, revokes the grant, signs the colleague
// out everywhere, forgets their trusted browsers, tries a recovery with nothing to recover (Z-05),
// and disables and enables their sign-in; the disabled colleague can't sign
// in. Each project works in its own company (seeded by apitest.SeedBrowser). Synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { admin: "orgadmin@tenant-a.example", colleague: "chitra@tenant-a.example", otherAdmin: "Org Admin B" }
    : { admin: "orgadmin@tenant-b.example", colleague: "chitra@tenant-b.example", otherAdmin: "Org Admin A" };

/** Picks a role in the grant dialog by its name, whatever its version. */
async function pickRole(dialog: ReturnType<Page["getByRole"]>, name: string) {
  const label = await dialog.getByRole("option", { name: new RegExp(`^${name} · version`) }).textContent();
  await dialog.getByLabel("Role").selectOption({ label: label ?? name });
}

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("an administrator changes a colleague's access", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const c = company(info.project.name);
  await signIn(page, c.admin);
  await expect(page).toHaveURL(/\/$/);

  // Roles: use and may assign apart, from the company's default roles.
  await page.goto("/admin/users?tab=roles");
  const main = page.getByRole("main");
  await main.getByRole("list", { name: "Roles" }).getByRole("button", { name: /Project manager/ }).click();
  const perms = main.getByRole("table", { name: "Permissions in the Project manager role" });
  await expect(perms.getByRole("row", { name: /projects\.master\.view/ })).toBeVisible();

  // People: only this company's people; open the colleague.
  await page.goto("/admin/users?tab=people");
  await main.getByLabel("Search people").fill("Chitra");
  await main.getByRole("button", { name: "Search" }).click();
  const people = main.getByRole("table", { name: "People list" });
  await expect(people.getByRole("row", { name: /Chitra C/ })).toContainText(c.colleague);
  await main.getByLabel("Search people").fill("Org Admin");
  await main.getByRole("button", { name: "Search" }).click();
  await expect(people.getByRole("row", { name: new RegExp(c.otherAdmin) })).toHaveCount(0);
  await main.getByLabel("Search people").fill("Chitra");
  await main.getByRole("button", { name: "Search" }).click();
  await main.getByRole("button", { name: "Open Chitra C" }).click();
  const panel = main.getByRole("region", { name: "Chitra C's access" });
  const grants = panel.getByRole("table", { name: "Grants" });
  await expect(grants.getByRole("row", { name: /Employee/ })).toBeVisible();

  // Grant Project manager for one branch: granted at once.
  await panel.getByRole("button", { name: "Grant role" }).click();
  let dialog = page.getByRole("dialog", { name: "Grant a role" });
  await pickRole(dialog, "Project manager");
  await expect(dialog.getByText("Granted immediately")).toBeVisible();
  await dialog.getByRole("radio", { name: /Selected branches/ }).check();
  await dialog.getByRole("checkbox").first().check();
  await dialog.getByRole("button", { name: "Grant role" }).click();
  await expect(dialog).toBeHidden();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(page.getByRole("status", { name: "Role granted" })).toContainText("Project manager granted");
  await expect(grants.getByRole("row", { name: /Project manager/ })).toBeVisible();
  await expect(panel.getByRole("table", { name: "Effective permissions" }).getByRole("row", { name: /projects\.master\.view/ })).toBeVisible();

  // HR holds permissions this administrator may not assign: refused, with the reason, nothing saved.
  await panel.getByRole("button", { name: "Grant role" }).click();
  dialog = page.getByRole("dialog", { name: "Grant a role" });
  await pickRole(dialog, "HR");
  await expect(dialog.getByText("Needs a second approval")).toBeVisible();
  await dialog.getByRole("button", { name: "Request approval" }).click();
  await expect(dialog.getByRole("alert")).toContainText("never granted in part");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(grants.getByRole("row", { name: /HR/ })).toHaveCount(0);

  // Revoke the grant.
  await grants.getByRole("button", { name: "Revoke Project manager" }).click();
  await page.getByRole("dialog", { name: "Revoke Project manager?" }).getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByRole("status", { name: "Role revoked" })).toContainText("Project manager revoked");
  await expect(grants.getByRole("row", { name: /Project manager/ })).toHaveCount(0);

  // Sign out everywhere.
  await panel.getByRole("button", { name: "Sign out everywhere" }).click();
  await page.getByRole("dialog", { name: "Sign Chitra C out everywhere?" }).getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(page.getByRole("status", { name: "Signed out everywhere" })).toContainText("signed out of every session");

  // Forget the colleague's trusted browsers (KL-19); recovering the account (D-03) answers that
  // there is no authenticator to reset (Recover user accounts: Organization admin by default).
  await panel.getByRole("button", { name: "Forget trusted browsers" }).click();
  await page.getByRole("dialog", { name: "Forget Chitra C's trusted browsers?" }).getByRole("button", { name: "Forget trusted browsers" }).click();
  await expect(page.getByRole("status", { name: "Trusted browsers forgotten" })).toContainText("trusted browsers were forgotten");
  await panel.getByRole("button", { name: "Recover account" }).click();
  dialog = page.getByRole("dialog", { name: "Recover Chitra C's account" });
  await dialog.getByRole("radio", { name: "Reset authenticator app" }).check();
  await dialog.getByRole("button", { name: "Recover account" }).click();
  await expect(dialog.getByRole("alert")).toContainText("nothing to recover");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  // Disable sign-in with a reason from the list and a note (D-06): the colleague can't sign in.
  await panel.getByRole("button", { name: "Disable sign-in" }).click();
  dialog = page.getByRole("dialog", { name: "Disable Chitra C's sign-in?" });
  await dialog.getByLabel("Reason").selectOption("Long leave or sabbatical");
  await dialog.getByLabel("Note (optional)").fill("Journey check: away until March.");
  await dialog.getByRole("button", { name: "Disable sign-in" }).click();
  await expect(page.getByRole("status", { name: "Sign-in disabled" })).toContainText("sign-in is disabled");
  const other = await browser.newContext({ ...test.info().project.use });
  const colleague = await other.newPage();
  await signIn(colleague, c.colleague);
  await expect(colleague.getByRole("alert").filter({ hasText: "isn't right" })).toBeVisible();
  await expect(colleague).toHaveURL(/\/sign-in/);

  // The history shows the reason and the note to the administrator.
  const history = panel.getByRole("list", { name: "Sign-in history" });
  await expect(history.getByRole("listitem").first()).toContainText("Disabled · Long leave or sabbatical");
  await expect(history.getByRole("listitem").first()).toContainText("Journey check: away until March.");

  // Enable again with a reason: the colleague signs in.
  await panel.getByRole("button", { name: "Enable sign-in" }).click();
  dialog = page.getByRole("dialog", { name: "Enable Chitra C's sign-in?" });
  await dialog.getByLabel("Reason").selectOption("Returned");
  await dialog.getByRole("button", { name: "Enable sign-in" }).click();
  await expect(page.getByRole("status", { name: "Sign-in enabled" })).toContainText("can sign in again");
  await expect(history.getByRole("listitem").first()).toContainText("Enabled · Returned");
  await signIn(colleague, c.colleague);
  await expect(colleague).toHaveURL(/\/$/);
  await other.close();
});
