import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Organisation pages at every size and theme (02-02, 02-03, 03-08, 15-01-c1, 01-06):
// layout and accessibility over e2e/mock-api.mjs data with long names. Behaviour runs
// against the real API in e2e/real-api/organisation.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s5";

const PAGES = [
  { name: "org-chart", path: "/organisation/structure", ready: "Open a manager to see their team" },
  { name: "branches", path: "/organisation/structure?tab=branches", ready: "Bengaluru Koramangala innovation and delivery centre" },
  { name: "departments", path: "/organisation/structure?tab=departments", ready: "Quality Assurance and Release Management" },
  { name: "designations", path: "/organisation/structure?tab=designations", ready: "Principal engineering and architecture leadership band" },
  // IMP-145: master data opens on its first list; the banks list and the routing are opened below.
  { name: "master-data", path: "/organisation/structure?tab=lists", ready: "the employee lifecycle drives probation" },
  { name: "holiday-calendar", path: "/organisation/holidays?year=2026", ready: "Tamil New Year and Dr Ambedkar Jayanti (observed by every branch)" },
  { name: "settings", path: "/admin/settings", ready: "Idle limit, privileged roles" },
  { name: "my-holidays", path: "/holidays?year=2026", ready: "Republic Day" },
];

for (const p of PAGES)
  test(`the ${p.name} page`, async ({ page }, info) => {
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await signInAs(page, "e2e-admin");
    await page.goto(p.path);
    // The first wave of parallel browsers on a cold server can take more than the default 5s.
    await expect(page.getByRole("main").getByText(p.ready).first()).toBeVisible({ timeout: 15_000 });
    await expectClean(page);
    await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-${p.name}.png`, fullPage: true });
    expect(errors).toEqual([]);
  });

test("the add-branch dialog fits", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/organisation/structure?tab=branches");
  await page.getByRole("main").getByRole("button", { name: "Add branch" }).click();
  await expect(page.getByRole("dialog", { name: "Add branch" }).getByLabel(/Code/)).toBeFocused();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-add-branch.png` });
});

// IMP-145: an editable list with a long value and its suggestions, and the read-only routing.
test("the master data lists fit", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/organisation/structure?tab=lists");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /Banks/ }).click();
  await expect(main.getByText("The Karur Vysya Co-operative Urban Development and Savings Bank Limited")).toBeVisible();
  await expect(main.getByRole("button", { name: "Add 2 suggested values" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-master-data-banks.png`, fullPage: true });
  await main.getByRole("button", { name: /Help desk routing/ }).click();
  await expect(main.getByRole("link", { name: "Manage in Roles" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-master-data-routing.png`, fullPage: true });
});

test("the add-grade dialog fits", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/organisation/structure?tab=designations");
  await page.getByRole("main").getByRole("button", { name: "Add grade" }).click();
  await expect(page.getByRole("dialog", { name: "Add grade" }).getByLabel(/Grade code/)).toBeFocused();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-add-grade.png` });
});

// Z-51b (IMP-347; KL-72): the branch card's figures and head, and the head dialog fits.
test("a branch card shows its figures and head, and its head dialog fits", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/organisation/structure?tab=branches");
  const card = page.getByRole("list", { name: "Branches" }).getByRole("listitem").filter({ hasText: "Chennai head office" });
  await expect(card.getByText("128")).toBeVisible({ timeout: 15_000 });
  await expect(card.getByText("Divya Natarajan")).toBeVisible();
  await expect(card.getByText("150 m")).toBeVisible();
  await expect(card.getByText("Registered")).toBeVisible();
  await card.getByRole("button", { name: "Change head of Chennai head office" }).click();
  const dialog = page.getByRole("dialog", { name: "Branch head of Chennai head office" });
  await expect(dialog.getByLabel("Branch head")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-branch-head.png` });
});

test("without the permission, the page says so", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/organisation/structure?tab=branches");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("You don't have access");
  await expectClean(page);
});

// PORT-003: the published holidays download as an iCalendar file.
test("my holidays download as a calendar file", async ({ page }) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/holidays?year=2026");
  const main = page.getByRole("main");
  await expect(main.getByText("Republic Day").first()).toBeVisible({ timeout: 15_000 });
  const [download] = await Promise.all([page.waitForEvent("download"), main.getByRole("button", { name: "Add to my calendar" }).click()]);
  expect(download.suggestedFilename()).toBe("Holidays_2026.ics");
  const path = await download.path();
  const text = (await import("node:fs")).readFileSync(path!, "utf8");
  expect(text.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  expect(text).toContain("SUMMARY:Republic Day\r\n");
  await expect(page.getByRole("status").filter({ hasText: "Holidays_2026.ics downloaded" })).toBeVisible();
});

// IMP-223 (KL-71): a draft calendar's holiday opens to correct or remove, and both dialogs fit.
test("a draft holiday's edit and remove dialogs", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/organisation/holidays?year=2026");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Edit Republic Day" }).click({ timeout: 15_000 });
  const edit = page.getByRole("dialog", { name: "Edit holiday" });
  await expect(edit.getByLabel("Name")).toHaveValue("Republic Day");
  // Exact: Z-35a added a "Date status" field to the dialog.
  await expect(edit.getByLabel("Date", { exact: true })).toHaveValue("2026-01-26");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-holiday-edit.png` });
  await edit.getByRole("button", { name: "Cancel" }).click();
  await main.getByRole("button", { name: "Delete Republic Day" }).click();
  const remove = page.getByRole("dialog", { name: "Delete Republic Day?" });
  await expect(remove).toContainText("Monday, 26 January 2026");
  await expectClean(page);
});

// Z-35a (D-25): each holiday shows its type, a tentative date is marked, and the add dialog sets
// both; the calendar copies to the next year.
test("holiday types, tentative dates and copying to next year", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/organisation/holidays?year=2026");
  const main = page.getByRole("main");
  const list = main.getByRole("list", { name: "Holidays in 2026" });
  // The type and the mark are two badges on the row (Holidays.dc.html L1144-1172; UX-B-031).
  const tentative = list.getByRole("listitem").filter({ has: page.getByText("Tentative", { exact: true }) });
  await expect(tentative.getByText("Festival", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText(/1 tentative · 1 optional/)).toBeVisible();
  const optional = list.getByRole("listitem").filter({ has: page.getByText("Optional", { exact: true }) });
  await expect(optional.getByText("Festival", { exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: "Copy to 2027" })).toBeVisible();
  await main.getByRole("button", { name: "Add holiday" }).click();
  const add = page.getByRole("dialog", { name: "Add holiday" });
  await expect(add.getByLabel("Type")).toHaveValue("company");
  await expect(add.getByLabel("Date status")).toHaveValue("confirmed");
  await expect(add.getByLabel("Kind")).toHaveValue("holiday");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-holiday-types.png` });
});

// Z-35b (D-25 (2)): My holidays shows the optional days and how many the employee has chosen.
test("my optional holidays and the allowance", async ({ page }) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/holidays?year=2026");
  const main = page.getByRole("main");
  await expect(main.getByText("You have chosen 0 of 2 optional holidays this year.")).toBeVisible({ timeout: 15_000 });
  // UX-B-032: the Holiday policy panel, with the viewer's count.
  await expect(main.getByRole("region", { name: "Holiday policy" })).toContainText("0 / 2 chosen");
  const optional = main.getByRole("list", { name: "Holidays in 2026" }).getByRole("listitem").filter({ has: page.getByText("Optional", { exact: true }) });
  await expect(optional.getByText("Festival", { exact: true })).toBeVisible();
  await expectClean(page);
});
