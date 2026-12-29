import { expect, test, type Browser, type Page } from "@playwright/test";

// Timesheets against the real API (13-01, 13-02, 05-01; TIME-001 to TIME-005, TIME-008): an
// administrator assigns an employee to a new project; the employee logs an entry on it (an
// entry over the daily limit is refused before sending), submits the week, and it reaches the
// administrator (no reporting manager), who approves it in Approvals and sees it in HR's
// timesheet weeks; the employee's week is then locked. IMP-161 (TIME-006): a day over 9 hours
// needs a note before the week is submitted, a week submitted after its deadline is marked late,
// and the approver reopens the approved week with a reason, which the employee then sees. Each
// browser project works in its own company (apitest.SeedBrowser). Synthetic data only; codes and
// titles carry the run, and each run uses a week no earlier run has submitted.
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
const dm = (d: string, year: boolean) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    ...(year ? { year: "numeric" } : {}),
  }).format(new Date(`${d}T00:00:00Z`));
/** The week as the screens write it: "30 Nov – 6 Dec 2026", "2 – 8 Nov 2026". */
const weekLabel = (ws: string) => {
  const end = plus(ws, 6);
  return ws.slice(0, 7) === end.slice(0, 7)
    ? `${Number(ws.slice(8))} – ${dm(end, true)}`
    : `${dm(ws, false)} – ${dm(end, true)}`;
};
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
    am.getByRole("heading", { level: 1, name: `Ledger ${run}` }),
  ).toBeVisible({ timeout: 15_000 });
  await am.getByRole("button", { name: "Assign someone" }).click();
  const assign = admin.getByRole("dialog");
  await assign.getByLabel("Person", { exact: true }).selectOption({ label: c.person });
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
    await expect(
      main
        .getByRole("list", { name: /^Days of / })
        .or(main.getByRole("tablist", { name: "Day" })),
    ).toBeVisible({
      timeout: 15_000,
    });
    if (
      await main
        .getByRole("button", { name: `Add entry for ${short(w)}` })
        .isVisible()
    ) {
      week = w;
      break;
    }
  }
  expect(week).not.toBe("");
  const monday = short(week);

  // An entry over the daily limit is refused before sending; a good one is saved.
  await main.getByRole("button", { name: `Add entry for ${monday}` }).click();
  const dialog = emp.getByRole("dialog", { name: "Add entry" });
  await dialog
    .getByLabel("Client")
    .selectOption({ label: `Timesheet client ${run}` });
  await dialog.getByLabel("Project").selectOption({ label: `Ledger ${run}` });
  await dialog.getByLabel("Jira ticket reference (optional)").fill("ledg-42");
  await dialog.getByLabel("Task description").fill(`Reconcile ledger ${run}`);
  await dialog.getByLabel("Estimated hours").fill("2");
  await dialog.getByLabel("Actual hours").fill("13");
  await dialog.getByRole("button", { name: "Save entry" }).click();
  await expect(dialog).toContainText("A day holds at most 12 hours");
  await dialog.getByLabel("Actual hours").fill("2.5");
  await dialog.getByRole("button", { name: "Save entry" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(
    emp
      .getByRole("status")
      .filter({ hasText: `Added “Reconcile ledger ${run}”` }),
  ).toBeVisible();
  await expect(
    main
      .getByRole("rowgroup", { name: `Entries on ${monday}` })
      .or(main.getByRole("list", { name: `Entries on ${monday}` })),
  ).toContainText("LEDG-42");

  // IMP-161: a day over 9 hours needs a note before the week goes; the note is added on the entry.
  const tuesday = short(plus(week, 1));
  // Below 900px only the selected day's entries show: choose Tuesday's tab first (UX-C-015).
  const dayTabs = main.getByRole("tablist", { name: "Day" });
  if (await dayTabs.isVisible())
    await dayTabs.getByRole("tab", { name: new RegExp(`^${tuesday}`) }).click();
  await main.getByRole("button", { name: `Add entry for ${tuesday}` }).click();
  const long = emp.getByRole("dialog", { name: "Add entry" });
  await long
    .getByLabel("Client")
    .selectOption({ label: `Timesheet client ${run}` });
  await long.getByLabel("Project").selectOption({ label: `Ledger ${run}` });
  await long.getByLabel("Task description").fill(`Close ledger ${run}`);
  await long.getByLabel("Estimated hours").fill("8");
  await long.getByLabel("Actual hours").fill("9.5");
  await long.getByRole("button", { name: "Save entry" }).click();
  await expect(
    emp.getByRole("status").filter({ hasText: `Close ledger ${run}` }),
  ).toBeVisible();
  await main.getByRole("button", { name: "Submit week" }).click();
  const early = emp.getByRole("alertdialog", { name: /^Submit timesheet for / });
  await early.getByRole("button", { name: "Submit for approval" }).click();
  await expect(early.getByRole("alert")).toContainText(
    `Add a note to an entry on ${tuesday}`,
  );
  await early.getByRole("button", { name: "Keep editing" }).click();
  await main
    .getByRole("button", { name: `Edit “Close ledger ${run}” on ${tuesday}` })
    .click();
  const noting = emp.getByRole("dialog", { name: "Edit entry" });
  await noting.getByLabel("Note (optional)").fill("Month-end close ran late");
  await noting.getByRole("button", { name: "Save entry" }).click();
  await expect(main.getByText("Month-end close ran late")).toBeVisible();

  // Submit the week; it is past its deadline, so it is marked late, not refused.
  await main.getByRole("button", { name: "Submit week" }).click();
  const confirm = emp.getByRole("alertdialog", { name: /^Submit timesheet for / });
  await confirm.getByRole("button", { name: "Submit for approval" }).click();
  await expect(
    emp.getByRole("status").filter({ hasText: "for approval" }),
  ).toBeVisible();
  await expect(main.getByText("Awaiting approval").first()).toBeVisible();
  await expect(main.getByText("Submitted late").first()).toBeVisible();
  await expect(main.getByRole("button", { name: /^Add entry/ })).toHaveCount(0);

  // The administrator approves it in Approvals and sees it in HR's timesheet weeks.
  await admin.goto("/team/approvals");
  await admin
    .getByRole("button", { name: /^Timesheets/ })
    .click({ timeout: 15_000 });
  // The queue and the selected week's detail (UX-C-019): open the employee's week, check its
  // entries, approve it from the detail pane.
  // Earlier runs may have left weeks of the same person: open each until this run's entry shows.
  const opens = admin
    .getByRole("list", { name: "Waiting for your decision" })
    .getByRole("button", { name: new RegExp(`^Open ${c.name} \\d`) }); // the row's name is what it shows: the person, then the week
  await expect(opens.first()).toBeVisible();
  const pane = admin.getByRole("region", {
    name: new RegExp(`^${c.name}'s timesheet for`),
  });
  for (let i = 0, n = await opens.count(); i < n; i++) {
    await opens.nth(i).click();
    if ((await pane.getByText(`Reconcile ledger ${run}`).count()) > 0) break;
  }
  await expect(pane.getByRole("table", { name: /^Entries/ })).toContainText(
    `Reconcile ledger ${run}`,
  );
  await pane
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

  // IMP-161: the approver reopens the approved week with a reason (earlier runs' weeks may page it).
  const view = admin
    .getByRole("table", { name: "Timesheet weeks" })
    .getByRole("button", {
      name: `View ${c.name}'s week of ${weekLabel(week)}`,
    });
  const more = admin.getByRole("main").getByRole("button", { name: "Show more" });
  while (!(await view.isVisible()) && (await more.isVisible())) {
    await more.click();
    await expect(admin.getByRole("main").getByText("Loading…")).toHaveCount(0, { timeout: 15_000 });
  }
  await view.click();
  const sheet = admin.getByRole("dialog", {
    name: `${c.name}'s timesheet, ${weekLabel(week)}`,
  });
  await expect(sheet).toContainText("Month-end close ran late", {
    timeout: 15_000,
  });
  await sheet
    .getByLabel("Reason for reopening")
    .fill(`Split Tuesday by task ${run}`);
  await sheet.getByRole("button", { name: "Reopen week" }).click();
  await expect(
    admin
      .getByRole("status")
      .filter({ hasText: `Reopened ${c.name}'s week of ${weekLabel(week)}` }),
  ).toBeVisible();

  // The employee sees why, and can correct the week again; it stays marked late.
  await emp.reload();
  await expect(main.getByRole("note")).toContainText(
    `Split Tuesday by task ${run}`,
    { timeout: 15_000 },
  );
  await expect(main.getByText("Submitted late").first()).toBeVisible();
  await expect(
    main.getByRole("button", { name: `Add entry for ${monday}` }),
  ).toBeVisible();
  await signOut(emp, c.name);
});
