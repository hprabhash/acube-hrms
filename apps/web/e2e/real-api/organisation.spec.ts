import { expect, test, type Page } from "@playwright/test";

// Organisation against the real API (02-02, 02-03, 03-08, 15-01-c1, 01-06; ORG-003 to
// ORG-006, HR-015, PORT-003): an organisation admin adds and edits branches, departments
// and designations, changes a security setting, builds and publishes a holiday calendar,
// and sees it as an employee would. Each project signs in to its own company, so each
// company's records stay out of the other's lists. The organisation admin is Omar Structure
// (structure@), an account of his own (IMP-184, KL-115). Synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { admin: "structure@tenant-a.example", code: "MDU", branch: "Madurai", other: "Tiruchirappalli" }
    : { admin: "structure@tenant-b.example", code: "TRY", branch: "Tiruchirappalli", other: "Madurai" };

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
}

test("an organisation admin manages branches, departments and designations", async ({ page }, info) => {
  // About 25 steps: the same budget as the other long journeys, not the 30-second default, which a
  // whole-suite run on a loaded machine exceeded (IMP-184).
  test.setTimeout(120_000);
  const c = company(info.project.name);
  await signIn(page, c.admin);
  await page.goto("/organisation/structure?tab=branches");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Organisation");

  await main.getByRole("button", { name: "Add branch" }).click();
  let dialog = page.getByRole("dialog", { name: "Add branch" });
  await dialog.getByLabel(/Code/).fill(c.code.toLowerCase());
  await dialog.getByLabel("Name").fill(c.branch);
  await dialog.getByLabel("State").fill("Tamil Nadu");
  await dialog.getByRole("button", { name: "Add branch" }).click();
  await expect(dialog).toBeHidden();
  const card = main.getByRole("listitem").filter({ has: page.getByRole("heading", { name: c.branch }) });
  await expect(card).toContainText(c.code);
  // The other company's branch never shows here.
  await expect(main.getByRole("heading", { name: c.other })).toHaveCount(0);

  // A second add with the same code is refused on the code field.
  await main.getByRole("button", { name: "Add branch" }).click();
  dialog = page.getByRole("dialog", { name: "Add branch" });
  await dialog.getByLabel(/Code/).fill(c.code);
  await dialog.getByLabel("Name").fill("Duplicate");
  await dialog.getByRole("button", { name: "Add branch" }).click();
  await expect(dialog.getByText("Another branch already uses this code.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await card.getByRole("button", { name: `Edit branch ${c.branch}` }).click();
  dialog = page.getByRole("dialog", { name: `Edit ${c.branch}` });
  await dialog.getByLabel("Status").selectOption("inactive");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(card).toContainText("Inactive");

  await main.getByRole("link", { name: "Departments" }).click();
  await expect(page).toHaveURL(/tab=departments/);
  await main.getByRole("button", { name: "Add department" }).click();
  dialog = page.getByRole("dialog", { name: "Add department" });
  await dialog.getByLabel("Name").fill(`Field Operations ${c.code}`);
  await dialog.getByRole("button", { name: "Add department" }).click();
  await expect(main.getByRole("rowheader", { name: `Field Operations ${c.code}` })).toBeVisible();
  // A sub-department, then moved back to the top level (a PATCH with null).
  await main.getByRole("button", { name: "Add department" }).click();
  dialog = page.getByRole("dialog", { name: "Add department" });
  await dialog.getByLabel("Name").fill(`Drone Survey ${c.code}`);
  await dialog.getByLabel("Part of").selectOption({ label: `Field Operations ${c.code}` });
  await dialog.getByRole("button", { name: "Add department" }).click();
  const sub = main.getByRole("row").filter({ has: page.getByRole("rowheader", { name: `Drone Survey ${c.code}` }) });
  await expect(sub).toContainText(`Field Operations ${c.code}`);
  await sub.getByRole("button", { name: `Edit Drone Survey ${c.code}` }).click();
  dialog = page.getByRole("dialog", { name: `Edit Drone Survey ${c.code}` });
  await dialog.getByLabel("Part of").selectOption("");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(sub).toContainText("Top level");
  await page.reload();
  await expect(main.getByRole("row").filter({ has: page.getByRole("rowheader", { name: `Drone Survey ${c.code}` }) })).toContainText("Top level");

  await main.getByRole("link", { name: "Designations" }).click();
  await main.getByRole("button", { name: "Add designation" }).click();
  dialog = page.getByRole("dialog", { name: "Add designation" });
  await dialog.getByLabel("Name").fill(`Site Lead ${c.code}`);
  await dialog.getByRole("button", { name: "Add designation" }).click();
  await expect(main.getByRole("rowheader", { name: `Site Lead ${c.code}` })).toBeVisible();
});

test("an organisation admin changes a security setting", async ({ page }, info) => {
  await signIn(page, company(info.project.name).admin);
  await page.goto("/admin/settings");
  const main = page.getByRole("main");
  const idle = main.getByLabel("Idle limit, other roles");
  await expect(idle).toHaveValue("480");
  await idle.fill("240");
  await main.getByRole("button", { name: "Save changes" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(page.getByRole("status", { name: "Settings saved" })).toBeVisible();
  await page.reload();
  await expect(main.getByLabel("Idle limit, other roles")).toHaveValue("240");
  await main.getByLabel("Idle limit, other roles").fill("480");
  await main.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status", { name: "Settings saved" })).toBeVisible();
});

test("an organisation admin publishes a holiday calendar that employees then see", async ({ page }, info) => {
  // The budget of the other long journeys, not the 30-second default (IMP-184).
  test.setTimeout(120_000);
  await signIn(page, company(info.project.name).admin);
  await page.goto("/organisation/holidays?year=2030");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Start 2030 calendar" }).click();
  await expect(main.getByText("No holidays yet")).toBeVisible();
  await main.getByRole("button", { name: "Add holiday" }).click();
  const dialog = page.getByRole("dialog", { name: "Add holiday" });
  await dialog.getByLabel("Name").fill("Republic Day");
  await dialog.getByLabel("Date", { exact: true }).fill("2030-01-26");
  await dialog.getByRole("button", { name: "Add holiday" }).click();
  await expect(main.getByText("Saturday, 26 January 2030")).toBeVisible();
  await expect(main.getByText(/falls on a weekend/)).toBeVisible();
  // IMP-223: a mistyped holiday is corrected, and a wrong one removed, before publishing.
  await main.getByRole("button", { name: "Add holiday" }).click();
  await dialog.getByLabel("Name").fill("Independance Day");
  await dialog.getByLabel("Date", { exact: true }).fill("2030-08-14");
  await dialog.getByRole("button", { name: "Add holiday" }).click();
  await main.getByRole("button", { name: "Edit Independance Day" }).click();
  const edit = page.getByRole("dialog", { name: "Edit holiday" });
  await edit.getByLabel("Name").fill("Independence Day");
  await edit.getByLabel("Date", { exact: true }).fill("2030-08-15");
  await edit.getByRole("button", { name: "Save holiday" }).click();
  await expect(main.getByText("Thursday, 15 August 2030")).toBeVisible();
  await main.getByRole("button", { name: "Delete Independence Day" }).click();
  await page.getByRole("dialog", { name: "Delete Independence Day?" }).getByRole("button", { name: "Delete" }).click();
  await expect(main.getByText("Independence Day")).toHaveCount(0);
  await main.getByRole("button", { name: "Publish 2030" }).click();
  await page.getByRole("dialog", { name: "Publish the 2030 calendar?" }).getByRole("button", { name: "Publish" }).click();
  // The status card (UX-B-029): the title, then the note row with the counts.
  const status = main.getByRole("region", { name: "2030 calendar status" });
  await expect(status.getByRole("heading", { name: "2030 calendar · Whole organisation" })).toBeVisible();
  await expect(status.getByText(/1 holiday · published /)).toBeVisible();
  await expect(main.getByRole("button", { name: "Add holiday" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: /^Edit / })).toHaveCount(0);

  await page.goto("/holidays?year=2030");
  await expect(page.getByRole("main").getByRole("list", { name: "Holidays in 2030" })).toContainText("Republic Day");
});

test("a user without organisation permissions is told so", async ({ page }, info) => {
  await signIn(page, info.project.metadata.identifier as string);
  await page.goto("/organisation/structure?tab=branches");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("You don't have access to the organisation structure");
  // Sign out, so this person's session list is as the security journeys expect.
  // The account menu is on the avatar in the top bar (IMP-075).
  await page.getByRole("button", { name: new RegExp("^Account menu: " + info.project.metadata.name as string) }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});
