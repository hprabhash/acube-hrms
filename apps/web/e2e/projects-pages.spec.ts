import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Clients & projects and My projects at every size and theme (12-01 to 12-03): layout and
// accessibility over e2e/mock-api.mjs data with worst-case names. Behaviour runs against the
// real API in e2e/real-api/projects.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s11";
const PROJECT = "0190a0a0-0000-7000-8000-000000000951";

test("the projects list and the clients tab", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/projects");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Projects" })).toContainText("Fleet tracking app", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-projects.png`, fullPage: true });
  await main.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Clients" }).click();
  await expect(main.getByRole("table", { name: "Clients" })).toContainText("Acubetech internal", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-clients.png`, fullPage: true });
});

test("the new-project dialog fits", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/projects");
  await page.getByRole("main").getByRole("button", { name: "New project" }).click({ timeout: 15_000 });
  await expect(page.getByRole("dialog", { name: "New project" }).getByLabel("Client")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-new-project.png` });
});

test("a project with assignments and rates", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto(`/projects/${PROJECT}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Assignments" })).toContainText("Arjun Subramanian", { timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Billing rates" })).toContainText("No rate: earns nothing");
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
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-projects.png`, fullPage: true });
});
