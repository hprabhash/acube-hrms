import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Google sign-in screens (IMP-149; AUTH-002, AUTH-003) at every size and theme, over
// e2e/mock-api.mjs: "Continue with Google" on sign-in, the generic Google error, "Accept with
// Google" on an invitation, and My profile › Security › Google account. Their behaviour runs
// against the real API and a local test sign-in provider in e2e/real-api/google.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/google";

test("sign-in offers Google and shows one generic Google error", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/sign-in?error=google");
  const main = page.getByRole("main");
  const google = main.getByRole("link", { name: "Continue with Google" });
  await expect(google).toBeVisible();
  await expect(google).toHaveAttribute("href", "/api/v1/auth/oidc/google/authorize?intent=sign_in");
  await expect(main.getByRole("alert")).toContainText("Couldn't sign you in with Google");
  await expect(main.getByText(/Microsoft|Single sign-on/)).toHaveCount(0);
  // The message shows once: the address no longer carries it.
  await expect(page).toHaveURL(/\/sign-in$/);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-sign-in.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test("an invitation offers Accept with Google", async ({ page }, info) => {
  await page.goto(`/invitation#token=${"A".repeat(43)}`);
  const main = page.getByRole("main");
  const google = main.getByRole("link", { name: "Accept with Google" });
  await expect(google).toBeVisible();
  await expect(google).toHaveAttribute("href", "/api/v1/auth/oidc/google/authorize?intent=accept_invitation");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-invitation.png`, fullPage: true });
});

test("the security page shows the linked Google account and its unlink form", async ({ page }, info) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile/security?google=linked");
  const card = page.getByRole("main").getByRole("region", { name: "Google account" });
  await expect(card.getByText("Google account linked")).toBeVisible();
  await expect(card.getByText("Linked", { exact: true })).toBeVisible();
  await expect(card.getByText("divya.natarajan@ats.example")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-security.png`, fullPage: true });
  await card.getByRole("button", { name: "Unlink" }).click();
  await expect(card.getByLabel("Current password")).toBeFocused();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-security-unlink.png`, fullPage: true });
  expect(errors).toEqual([]);
});
