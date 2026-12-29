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

// The branch filter's longest name ran 11px past a 390px phone where the text is drawn a little
// wider (Linux; PR 1's CI run). At 320px it is past the edge on every platform, so it is checked there.
test("the branch filter stays on the narrowest phone", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile-light", "one narrow size is enough");
  await page.setViewportSize({ width: 320, height: 844 });
  await signInAs(page, "e2e-admin");
  await page.goto("/hr");
  const branches = page.getByRole("main").getByRole("radiogroup", { name: "Branch" });
  await expect(branches).toBeVisible({ timeout: 15_000 });
  for (const box of [branches, ...(await branches.getByRole("radio").all())]) {
    const at = (await box.boundingBox())!;
    expect(at.x, "left edge").toBeGreaterThanOrEqual(0);
    expect(at.x + at.width, "right edge").toBeLessThanOrEqual(320);
  }
});
