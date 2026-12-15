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
  { name: "designations", path: "/organisation/structure?tab=designations", ready: "Principal Engineer, Platform Reliability and Developer Experience" },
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

test("without the permission, the page says so", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/organisation/structure?tab=branches");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("You don't have access");
  await expectClean(page);
});
