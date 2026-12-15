import { expect, test, type Browser, type Page } from "@playwright/test";

// Timesheets against the real API (13-01, 13-02, 05-01; TIME-001 to TIME-005, TIME-008): an
// administrator assigns an employee to a new project; the employee logs an entry on it (an
// entry over the daily limit is refused before sending), submits the week, and it reaches the
// administrator (no reporting manager), who approves it in Approvals and sees it in HR's
// timesheet weeks; the employee's week is then locked. Each browser project works in its own
// company (apitest.SeedBrowser). Synthetic data only; codes and titles carry the run, and
// each run uses a week no earlier run has submitted.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? {
        admin: "orgadmin@tenant-a.example",
        login: "ATS-000001",
        person: "Asha A · ATS-000001",
        name: "Asha A",
      }
    : {
        admin: "orgadmin@tenant-b.example",
        login: "bala@tenant-b.example",
        person: "Bala B · TBX-000001",
        name: "Bala B",
      };

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
}

async function signOut(page: Page, name: string) {
  // The account menu is on the avatar in the top bar (IMP-075).
  await page.getByRole("button", { name: new RegExp("^Account menu: " + name) }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
}

async function as(browser: Browser, identifier: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, identifier);
  return page;
}

const plus = (d: string, days: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + days * 86400000)
    .toISOString()
    .slice(0, 10);
const short = (d: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  })
    .format(new Date(`${d}T00:00:00Z`))
    .replace(",", "");

test("an employee logs and submits a week, and the administrator approves it", async ({
  browser,
}, info) => {
  test.setTimeout(240_000);
  const c = company(info.project.name);
  const run = `${info.project.name.startsWith("desktop") ? "D" : "M"}${Date.now() % 1000000}`;

  // The administrator adds a client and a project, and assigns the employee from 1 Jan 2026.
  const admin = await as(browser, c.admin);
  await admin.goto("/projects?tab=clients");
  const am = admin.getByRole("main");
  await am
    .getByRole("button", { name: "Add client" })
    .click({ timeout: 15_000 });
  const addClient = admin.getByRole("dialog", { name: "Add client" });
  await addClient.getByLabel("Client name").fill(`Timesheet client ${run}`);
  await addClient.getByLabel("Client code").fill(`TS${run}`);
  await addClient.getByRole("button", { name: "Add client" }).click();
  await expect(am.getByRole("table", { name: "Clients" })).toContainText(
    `Timesheet client ${run}`,
  );
  await admin.goto("/projects");
  await am
    .getByRole("button", { name: "New project" })
    .click({ timeout: 15_000 });
  const add = admin.getByRole("dialog", { name: "New project" });
  // The directory's project form (IMP-134): not billable unless chosen.
  await add.getByLabel("Project name").fill(`Ledger ${run}`);
  await add
    .getByLabel("Client", { exact: true })
    .selectOption({ label: `Timesheet client ${run}` });
  await add.getByLabel("Project code").fill(`TP${run}`);
  await add.getByRole("tab", { name: /Schedule & budget/ }).click();
  await add.getByLabel("Start date").fill("2026-01-01");
  await add.getByRole("button", { name: "Create project" }).click();
  await am.getByRole("button", { name: `Open Ledger ${run}` }).click({ timeout: 15_000 });
  await admin
    .getByRole("dialog", { name: `Ledger ${run}` })
    .getByRole("link", { name: "Billing and rates" })
    .click();
  await expect(
    am.getByRole("heading", { level: 2, name: `Ledger ${run}` }),
  ).toBeVisible({ timeout: 15_000 });
  await am.getByRole("button", { name: "Assign someone" }).click();
  const assign = admin.getByRole("dialog");
  await assign.getByLabel("Person").selectOption({ label: c.person });
  await assign.getByLabel("Start date").fill("2026-01-01");
  await assign.getByLabel("Allocation (%)").fill("20");
  await assign.getByLabel("Billing").selectOption("false");
  await assign.getByRole("button", { name: "Assign" }).click();
  await expect(am.getByRole("table", { name: "Assignments" })).toContainText(
    c.name,
  );

  // The employee finds a week of 2026 that is still open (earlier runs submitted others).
  const emp = await as(browser, c.login);
  const main = emp.getByRole("main");
  let week = "";
  for (let k = 0, s = Math.floor(Date.now() / 60000) % 46; k < 46; k++) {
    const w = plus("2026-01-05", ((s + k) % 46) * 7);
    await emp.goto(`/timesheets?week=${w}`);
    await expect(main.getByRole("list", { name: /^Days of / })).toBeVisible({
      timeout: 15_000,
    });
    if (
      await main
        .getByRole("button", { name: `Add entry on ${short(w)}` })
        .isVisible()
    ) {
      week = w;
      break;
    }
  }
  expect(week).not.toBe("");
  const monday = short(week);

  // An entry over the daily limit is refused before sending; a good one is saved.
  await main.getByRole("button", { name: `Add entry on ${monday}` }).click();
  const dialog = emp.getByRole("dialog", { name: "Add entry" });
  await dialog
    .getByLabel("Client")
    .selectOption({ label: `Timesheet client ${run}` });
  await dialog.getByLabel("Project").selectOption({ label: `Ledger ${run}` });
  await dialog.getByLabel("Jira reference (optional)").fill("ledg-42");
  await dialog.getByLabel("Title").fill(`Reconcile ledger ${run}`);
  await dialog.getByLabel("Estimated hours").fill("2");
  await dialog.getByLabel("Actual hours").fill("13");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(dialog).toContainText("A day holds at most 12 hours");
  await dialog.getByLabel("Actual hours").fill("2.5");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(
    main
      .getByRole("status")
      .filter({ hasText: `Added “Reconcile ledger ${run}”` }),
  ).toBeVisible();
  await expect(
    main.getByRole("list", { name: `Entries on ${monday}` }),
  ).toContainText("LEDG-42");

  // Submit the week.
  await main.getByRole("button", { name: "Submit week" }).click();
  const confirm = emp.getByRole("dialog", { name: /^Submit timesheet for / });
  await confirm.getByRole("button", { name: "Submit week" }).click();
  await expect(
    main.getByRole("status").filter({ hasText: "for approval" }),
  ).toBeVisible();
  await expect(main.getByText("Awaiting approval").first()).toBeVisible();
  await expect(main.getByRole("button", { name: /^Add entry/ })).toHaveCount(0);

  // The administrator approves it in Approvals and sees it in HR's timesheet weeks.
  await admin.goto("/team/approvals");
  await admin
    .getByRole("button", { name: /^Timesheets/ })
    .click({ timeout: 15_000 });
  const item = admin
    .getByRole("list", { name: "Waiting for your decision" })
    .getByRole("listitem")
    .filter({ hasText: c.name })
    .filter({
      has: admin.getByRole("button", {
        name: new RegExp(`^Approve ${c.name}'s timesheet for`),
      }),
    });
  await item.getByText("Show entries").first().click();
  const mine = item.filter({ hasText: `Reconcile ledger ${run}` });
  await mine
    .getByRole("button", {
      name: new RegExp(`^Approve ${c.name}'s timesheet for`),
    })
    .click();
  await expect(
    admin
      .getByRole("status")
      .filter({ hasText: `Approved ${c.name}'s timesheet` }),
  ).toBeVisible();
  await admin.goto("/hr/timesheets");
  await admin
    .getByRole("main")
    .getByRole("button", { name: "Approved" })
    .click({ timeout: 15_000 });
  await expect(
    admin.getByRole("table", { name: "Timesheet weeks" }),
  ).toContainText(c.name);

  // The employee's week is approved and locked.
  await emp.reload();
  await expect(main.getByText("Approved").first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    main.getByRole("button", { name: /^(Add entry|Edit|Delete)/ }),
  ).toHaveCount(0);
  await signOut(emp, c.name);
});
