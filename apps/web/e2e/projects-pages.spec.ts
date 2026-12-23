import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Clients & projects and My projects at every size and theme (12-01 to 12-03; IMP-134): layout and
// accessibility over e2e/mock-api.mjs data with worst-case names. Behaviour runs against the
// real API in e2e/real-api/projects.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s11";
const DIRECTORY = "../../.project/implementation/evidence/projects-directory";
const PROJECT = "0190a0a0-0000-7000-8000-000000000951";

test("the projects list and the clients tab", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/projects");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Projects" })).toContainText("Fleet tracking app", { timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Projects" })).toContainText("88%");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-projects.png`, fullPage: true });
  await main.getByRole("radio", { name: "Cards" }).click();
  await expect(main.getByRole("list", { name: "Projects" })).toContainText("Hours vs budget");
  await expectClean(page);
  await page.screenshot({ path: `${DIRECTORY}/${info.project.name}-project-cards.png`, fullPage: true });
  await main.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: /Clients/ }).click();
  await expect(main.getByRole("table", { name: "Clients" })).toContainText("Acubetech internal", { timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Clients" })).toContainText("Sunita Raghavendra Ramaswamy Iyengar");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-clients.png`, fullPage: true });
});

test("the project sheet: overview, hours and team", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/projects");
  await page.getByRole("main").getByRole("button", { name: /^Open Customer self-service portal/ }).first().click({ timeout: 15_000 });
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("Budget nearly used")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${DIRECTORY}/${info.project.name}-sheet-overview.png` });
  await sheet.getByRole("tab", { name: "Hours" }).click();
  await expect(sheet.getByRole("img", { name: /Approved hours, last 12 weeks/ })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${DIRECTORY}/${info.project.name}-sheet-hours.png` });
  await sheet.getByRole("tab", { name: /Team/ }).click();
  await expect(sheet.getByRole("list", { name: "Team" })).toContainText("Vignesh Murugan");
  await expectClean(page);
});

test("the assignments tab", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/projects?tab=assignments");
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "Assignments" });
  await expect(table).toContainText("Meena Krishnan", { timeout: 15_000 });
  await expect(table).toContainText("Ended · time can't be logged");
  await expectClean(page);
  await page.screenshot({ path: `${DIRECTORY}/${info.project.name}-assignments.png`, fullPage: true });
  await main.getByRole("button", { name: "Assign people" }).click();
  await expect(page.getByRole("dialog", { name: "Assign people to a project" }).getByLabel("Person", { exact: true })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${DIRECTORY}/${info.project.name}-assign-form.png` });
});

test("the new-project form and the client form fit", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/projects");
  await page.getByRole("main").getByRole("button", { name: "New project" }).click({ timeout: 15_000 });
  const form = page.getByRole("dialog", { name: "New project" });
  await expect(form.getByLabel("Client")).toBeVisible();
  await form.getByRole("button", { name: "Create project" }).click();
  await expect(form.getByText("Project name is required.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-new-project.png` });
  await page.goto("/projects?tab=clients");
  await page.getByRole("main").getByRole("button", { name: "Add client" }).click({ timeout: 15_000 });
  await expect(page.getByRole("dialog", { name: "Add client" }).getByLabel("Client name")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${DIRECTORY}/${info.project.name}-client-form.png` });
});
test("a project with assignments and rates", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto(`/projects/${PROJECT}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Assignments" })).toContainText("Arjun Subramanian", { timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Billing rates" })).toContainText("No rate: earns nothing");
  // Z-36 (D-26 (8)): the project's income by month.
  await expect(main.getByRole("table", { name: "Income by month" })).toContainText("Jun 2026");
  // Z-34a (D-23 (1)): the hours booked, with a query on a submitted entry.
  await expect(main.getByRole("table", { name: "Hours booked to this project" })).toContainText("Reconcile split-tender GST rounding");
  // Z-92b (D-45): each entry's Done % as entered.
  await expect(main.getByRole("table", { name: "Hours booked to this project" }).getByRole("columnheader", { name: "Done %" })).toBeVisible();
  await expect(main.getByRole("table", { name: "Hours booked to this project" })).toContainText("60%");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-project.png`, fullPage: true });
  await main.getByRole("button", { name: "Assign someone" }).click();
  await expect(page.getByRole("dialog").getByLabel("Billing")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-assign.png` });
});

test("my projects", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/projects");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "All my projects" })).toContainText("Internal HR system", { timeout: 15_000 });
  // Z-91c (PRJ-004): own logged hours, this month per project and all time by client.
  await expect(main.getByText("41.5 h this month")).toBeVisible();
  await expect(main.getByRole("region", { name: "Hours by client" })).toContainText("3,688.5 h");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-projects.png`, fullPage: true });
});

// Z-52c (KL-121): Projects › Settings, the dashboard and planner thresholds, reached from the tabs.
test("project settings", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/projects?tab=projects");
  const main = page.getByRole("main");
  await main.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Settings" }).click();
  await expect(main.getByRole("region", { name: "Project manager dashboard" }).getByLabel("Working week (hours)")).toHaveValue("40", { timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Resource planner" }).getByLabel("On the bench below (%)")).toHaveValue("50");
  await expect(main.getByRole("button", { name: "Save planner settings" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${DIRECTORY}/${info.project.name}-settings.png`, fullPage: true });
});

// Z-36 (D-26 (8)): the company's income by client, project and month, with export.
test("project income", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/projects/income");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Income by month and project" })).toContainText("Customer self-service portal", { timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Billable expense claims" })).toContainText("Northwind Retail");
  await expect(main.getByText(/1 billable assignment has no rate today/)).toBeVisible();
  await main.getByLabel("Show by").selectOption("client");
  await expect(main.getByRole("table", { name: "Income by client" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${DIRECTORY}/${info.project.name}-income.png`, fullPage: true });
});
