import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// My profile · Security (01-11-c1) at every size and theme: layout and
// accessibility over e2e/mock-api.mjs lists. Its behaviour runs against the
// real API in e2e/real-api/security.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s2w8";

for (const [who, token, twoStep] of [
  ["employee", "e2e-employee", "Off"],
  ["admin", "e2e-admin", "On"],
] as const)
  test(`the security page for an ${who} with two-step ${twoStep.toLowerCase()}`, async ({ page }, info) => {
    // Two accessibility scans and two full-page screenshots: slower than one check under load.
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await signInAs(page, token);
    await page.goto("/me/profile/security");
    const main = page.getByRole("main");
    // The hero names the person in the page's h1 (UX-B-020); "My profile" is the top bar's title.
    await expect(main.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(main.getByRole("navigation", { name: "Profile sections" }).getByRole("link", { name: "Security" })).toHaveAttribute("aria-current", "page");
    await expect(main.getByText("Safari on iPhone")).toBeVisible();
    await expect(main.getByText("Trusted browser 1")).toBeVisible();
    const twoStepCard = main.getByRole("region", { name: "Two-step verification" });
    await expect(twoStepCard.getByText(twoStep, { exact: true })).toBeVisible();
    await expectClean(page);
    await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-${who}.png`, fullPage: true });

    // The open forms must fit too.
    await main.getByRole("button", { name: "Change password" }).click();
    if (twoStep === "On") await twoStepCard.getByRole("button", { name: "Remove authenticator" }).click();
    await expect((twoStep === "On" ? twoStepCard : main).getByLabel("Current password").first()).toBeFocused();
    await expectClean(page);
    await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-${who}-forms.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
