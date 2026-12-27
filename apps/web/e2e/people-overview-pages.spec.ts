import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The people overview at every size and theme (03-01; IMP-072): layout and accessibility over
// e2e/mock-api.mjs report data, with long branch and department names. The figures' rules are
// the reports' own, covered by the API tests and e2e/real-api/reports.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/overview";

test("people overview", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("table", { name: "Branch statistics" }),
  ).toContainText("All branches", { timeout: 15_000 });
  for (const name of [
    "Key figures",
    "Attendance today",
    "Department distribution",
    /^Leave overview · /,
    "Waiting for you",
  ])
    await expect(main.getByRole("region", { name })).toBeVisible();
  // UX-A-035: who is on leave today is a figure and a disclosure in the one leave card.
  await expect(
    main.getByRole("region", { name: /^Leave overview · / }),
  ).toContainText("on leave today");
  // Z-92d (D-46): today's late arrivals and outside-office check-ins.
  await expect(main.getByRole("region", { name: "Attendance today" })).toContainText("Late arrivals3");
  await expect(main.getByRole("region", { name: "Attendance today" })).toContainText("Outside office2");
  // UX-A-034 (D-82): today's early departures.
  await expect(main.getByRole("region", { name: "Attendance today" })).toContainText("Early departures4");
  await expect(main.getByRole("status")).toHaveCount(0, { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-overview.png`,
    fullPage: true,
  });
});
