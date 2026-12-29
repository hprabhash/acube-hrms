import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

// My profile · Security against the real API (01-11-c1; AUTH-011, AUTH-014):
// signing out another session, changing the password, and the whole two-step
// life cycle with a real authenticator code. The person is Sami Security
// (sec@tenant-*.example, apitest.SeedBrowser), whom no other journey signs in as,
// so the sessions counted are this journey's own and the suite runs in one
// invocation (IMP-184, KL-115). Each journey still leaves the account as it
// found it (same password, two-step off), so the spec can run again.
// Synthetic fixtures only.
const PASSWORD = "Correct-Horse-Battery-9"; // set by the Go test server (newEnv)
const NEW_PASSWORD = "Brand-New-Pass-2026!";

/** This journey's own person in each browser project's company. */
function person(project: string) {
  return { identifier: `sec@${project.startsWith("desktop") ? "tenant-a" : "tenant-b"}.example`, name: "Sami Security" };
}

/** RFC 6238 code for a base32 key: SHA-1, 6 digits, 30 seconds (BR-SEC-TOTP). */
function totp(base32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of base32.replace(/[\s=]/g, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, "0");
}

async function signIn(page: Page, identifier: string, password = PASSWORD) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function openSecurity(page: Page) {
  await page.goto("/me/profile/security");
  return page.getByRole("main");
}

async function changePassword(page: Page, from: string, to: string) {
  const main = page.getByRole("main");
  const card = main.getByRole("region", { name: "Password" });
  await card.getByRole("button", { name: "Change password" }).click();
  await card.getByLabel("Current password").fill(from);
  await card.getByLabel("New password", { exact: true }).fill(to);
  await card.getByLabel("Confirm new password").fill(to);
  await card.getByRole("button", { name: "Save password" }).click();
  // Said after the page reloads, in the live region beside the details' own loading status.
  await expect(main.getByRole("status").filter({ hasText: "Password changed" })).toBeVisible();
}

test("signs out another session, and changes the password", async ({ page, browser }, info) => {
  // Three browsers and about 30 steps: the budget of the other long journeys (IMP-184).
  test.setTimeout(120_000);
  const { identifier } = person(info.project.name);
  // A second browser signs in as the same person.
  const other = await browser.newContext({ baseURL: info.project.use.baseURL });
  const otherPage = await other.newPage();
  await signIn(otherPage, identifier);

  await signIn(page, identifier);
  const main = await openSecurity(page);
  const sessions = main.getByRole("region", { name: "Signed-in sessions" });
  await expect(sessions.getByText("Current")).toBeVisible();
  const signOut = sessions.getByRole("button", { name: /^Sign out .*, signed in / });
  await expect(signOut).toHaveCount(1);
  await signOut.click();
  await expect(main.getByRole("status").filter({ hasText: "Signed out of" })).toBeVisible();
  await expect(signOut).toHaveCount(0);
  await otherPage.goto("/");
  await expect(otherPage).toHaveURL(/\/sign-in$/);
  await other.close();

  // A wrong current password is refused on its field.
  const card = main.getByRole("region", { name: "Password" });
  await card.getByRole("button", { name: "Change password" }).click();
  await card.getByLabel("Current password").fill("Not-The-Password-1");
  await card.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await card.getByLabel("Confirm new password").fill(NEW_PASSWORD);
  await card.getByRole("button", { name: "Save password" }).click();
  await expect(card.getByText("That password isn't right")).toBeVisible();
  await card.getByRole("button", { name: "Cancel" }).click();

  // The change keeps this browser signed in, with a new session.
  await changePassword(page, PASSWORD, NEW_PASSWORD);
  await expect(page).toHaveURL(/\/me\/profile\/security$/);
  await expect(main.getByRole("region", { name: "Signed-in sessions" }).getByText("Current")).toBeVisible();

  // The new password signs in elsewhere; then put the fixture back.
  const fresh = await browser.newContext({ baseURL: info.project.use.baseURL });
  const freshPage = await fresh.newPage();
  await signIn(freshPage, identifier, NEW_PASSWORD);
  await fresh.close();
  await page.reload();
  await changePassword(page, NEW_PASSWORD, PASSWORD);
});

test("turns two-step verification on, regenerates codes, signs in with a code, and turns it off", async ({
  page,
}, info) => {
  // Signing in with a code waits for a fresh 30-second step (below).
  test.setTimeout(120_000);
  const { identifier, name } = person(info.project.name);
  await signIn(page, identifier);
  let main = await openSecurity(page);
  let card = main.getByRole("region", { name: "Two-step verification" });
  await expect(card.getByText("Off", { exact: true })).toBeVisible();

  await card.getByRole("button", { name: "Turn on two-step verification" }).click();
  // D-04: the current password is typed again first.
  await card.getByLabel("Current password").fill(PASSWORD);
  await card.getByRole("button", { name: "Continue" }).click();
  const key = (await card.locator("span.font-mono").first().innerText()).replace(/\s+/g, "");
  expect(key).toMatch(/^[A-Z2-7]{32}$/);
  await card.getByLabel("6-digit code").fill("000000");
  await card.getByRole("button", { name: "Verify and turn on" }).click();
  await expect(card.getByText(/That code didn't match/)).toBeVisible();
  await card.getByLabel("6-digit code").fill(totp(key));
  await card.getByRole("button", { name: "Verify and turn on" }).click();
  await expect(card.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible();
  const codes = card.locator("ul li");
  expect(await codes.count()).toBeGreaterThan(0);
  const firstCode = await codes.first().innerText();
  await card.getByRole("button", { name: "I've saved my codes" }).click();
  await expect(main.getByRole("status").filter({ hasText: "Two-step verification is on" })).toBeVisible();
  await expect(card.getByText("On", { exact: true })).toBeVisible();

  // New codes replace the old ones.
  await card.getByRole("button", { name: "Generate new recovery codes" }).click();
  await card.getByRole("button", { name: "Generate new codes" }).click();
  await expect(card.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible();
  expect(await card.locator("ul li").allInnerTexts()).not.toContain(firstCode);
  await card.getByRole("button", { name: "I've saved my codes" }).click();

  // Sign out, and sign in again: now a code is asked for.
  // The account menu is on the avatar in the top bar (IMP-075).
  await page.getByRole("button", { name: new RegExp("^Account menu: " + name) }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  // The code used to enrol is spent: wait for the next 30-second step.
  const step = Math.floor(Date.now() / 30_000);
  await expect.poll(() => Math.floor(Date.now() / 30_000), { timeout: 35_000, intervals: [1_000] }).toBeGreaterThan(step);
  await page.getByLabel("Authenticator code").fill(totp(key));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/$/);

  // Turn it off with the password; the fixture is as it was.
  main = await openSecurity(page);
  card = main.getByRole("region", { name: "Two-step verification" });
  await card.getByRole("button", { name: "Remove authenticator" }).click();
  await card.getByLabel("Current password").fill("Wrong-Password-12");
  await card.getByRole("button", { name: "Remove two-step verification" }).click();
  await expect(card.getByText("That password isn't right")).toBeVisible();
  await card.getByLabel("Current password").fill(PASSWORD);
  await card.getByRole("button", { name: "Remove two-step verification" }).click();
  await expect(main.getByRole("status").filter({ hasText: "Two-step verification is off" })).toBeVisible();
  await expect(card.getByText("Off", { exact: true })).toBeVisible();
});
