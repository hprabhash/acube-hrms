import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

// The platform zone against the real API (IMP-129, IMP-130): a platform admin signs in with their
// own account and cookie, verifies with an authenticator (desktop-light sets one up first with
// the operator's enrolment code, E10; mobile-dark uses the admin whose authenticator is already
// set up), creates a company, suspends it with a reason and reactivates it. Synthetic accounts
// from apitest.SeedPlatform; fictional companies.
const PASSWORD = "Correct-Horse-Battery-9";
const ENROLMENT_CODE = "e10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10c"; // apitest.PlatformNewAdminCode
const DEMO_TOTP = "KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU"; // apitest.PlatformDemoTOTP

/** RFC 6238 code for a base32 key: SHA-1, 6 digits, 30 seconds. */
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

async function passwordStep(page: Page, email: string) {
  await page.goto("/platform/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("a platform admin signs in, creates a company, suspends and reactivates it", async ({ page }, info) => {
  test.setTimeout(120_000);
  const mobile = info.project.name === "mobile-dark";
  const tag = mobile ? "Two" : "One";

  // Without a platform session the zone sends you to its own sign-in.
  await page.goto("/platform");
  await expect(page).toHaveURL(/\/platform\/sign-in$/);

  if (!mobile) {
    await passwordStep(page, "nila@platform.example");
    await expect(page.getByRole("heading", { level: 1, name: "Set up your authenticator" })).toBeVisible();
    await page.getByLabel("Enrolment code").fill("not-the-code");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("That enrolment code didn't work");
    await page.getByLabel("Enrolment code").fill(ENROLMENT_CODE);
    await page.getByRole("button", { name: "Continue" }).click();
    const key = (await page.locator("code").first().innerText()).replace(/\s+/g, "");
    expect(key).toMatch(/^[A-Z2-7]{16,}$/);
    await page.getByLabel("Authenticator code").fill(totp(key));
    await page.getByRole("button", { name: "Confirm and continue" }).click();
    await expect(page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem").first()).toBeVisible();
    await page.getByRole("button", { name: "Continue to the platform" }).click();
  } else {
    await passwordStep(page, "ravi@platform.example");
    await expect(page.getByRole("heading", { level: 1, name: "Two-step verification" })).toBeVisible();
    await page.getByLabel("Authenticator code").fill(totp(DEMO_TOTP));
    await page.getByRole("button", { name: "Verify" }).click();
  }
  await expect(page).toHaveURL(/\/platform$/);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Platform overview" })).toBeVisible();
  await expect(main.getByRole("table", { name: "Company health" })).toBeVisible();

  // Create a company.
  await page.getByRole("navigation", { name: "Platform" }).getByRole("link", { name: "Companies" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Companies" })).toBeVisible();
  await main.getByRole("button", { name: "Add company" }).first().click();
  const form = page.getByRole("dialog", { name: "Add company" });
  const name = `Northstar Labs ${tag}`;
  await form.getByLabel("Company name").fill(name);
  await expect(form.getByLabel("Address name")).toHaveValue(`northstar-labs-${tag.toLowerCase()}`);
  await form.getByLabel("Employee ID prefix").fill(mobile ? "NSB" : "NSA");
  await form.getByLabel("First administrator's name").fill("Deepa Nair");
  await form.getByLabel("First administrator's email").fill(`deepa.${tag.toLowerCase()}@northstar.example`);
  await form.getByRole("button", { name: "Add company" }).click();
  // Creating a company sets up its roles and settings: on a loaded machine it can take longer than
  // the 5-second default (IMP-184 saw "Adding…" still shown), so wait as the other journeys do.
  // Outcomes are toasts (D-68), outside the page's main region.
  const created = page.getByRole("status", { name: `${name} created` });
  await expect(created).toContainText("invitation is emailed", { timeout: 15_000 });
  await expect(created).not.toContainText("deepa");

  // Suspend it with a reason, then reactivate it.
  await main.getByRole("searchbox", { name: "Search companies" }).fill(tag === "One" ? "northstar-labs-one" : "northstar-labs-two");
  await main.getByRole("button", { name: `Open ${name}` }).click();
  const sheet = page.getByRole("dialog", { name });
  await expect(sheet).toContainText("Invited, not yet accepted");
  await sheet.getByRole("button", { name: "Suspend company" }).click();
  const confirm = page.getByRole("dialog", { name: `Suspend ${name}?` });
  await confirm.getByLabel("Reason").fill("Owner asked to pause the account");
  await confirm.getByRole("button", { name: "Suspend company" }).click();
  await expect(page.getByRole("status", { name: `${name} suspended` })).toContainText("Nobody can sign in", { timeout: 15_000 });

  await main.getByRole("button", { name: `Open ${name}` }).click();
  await page.getByRole("dialog", { name }).getByRole("button", { name: "Reactivate company" }).click();
  const back = page.getByRole("dialog", { name: `Reactivate ${name}?` });
  await back.getByLabel("Reason").fill("Owner confirmed");
  await back.getByRole("button", { name: "Reactivate company" }).click();
  await expect(page.getByRole("status", { name: `${name} reactivated` })).toContainText("People can sign in again", { timeout: 15_000 });

  // The audit log has the three actions, naming the company.
  await page.getByRole("navigation", { name: "Platform" }).getByRole("link", { name: "Audit log" }).click();
  const log = main.getByRole("table", { name: "Platform audit log" });
  for (const action of ["Company created", "Company suspended", "Company reactivated"])
    await expect(log.getByRole("row").filter({ hasText: action }).filter({ hasText: name }).first()).toBeVisible();

  // D-86 (IMP-415): a demo company is filled with data, and a demo user signs in with the password
  // typed. Once is enough: the load is the same at every size.
  if (!mobile) {
    test.setTimeout(240_000);
    const demoPassword = "Sample-Password-2026";
    await page.getByRole("navigation", { name: "Platform" }).getByRole("link", { name: "Companies" }).click();
    await main.getByRole("button", { name: "Add company" }).first().click();
    await form.getByLabel("Company name").fill("Sahyadri Demo");
    await form.getByLabel("Employee ID prefix").fill("SHY");
    await form.getByLabel("First administrator's name").fill("Deepa Nair");
    await form.getByLabel("First administrator's email").fill("deepa@sahyadri.example");
    await form.getByRole("checkbox", { name: "Demo company" }).check();
    await form.getByRole("button", { name: "Add company" }).click();
    await expect(page.getByRole("status", { name: "Sahyadri Demo created" })).toBeVisible({ timeout: 15_000 });
    await main.getByRole("button", { name: "Open Sahyadri Demo" }).click();
    const panel = page.getByRole("dialog", { name: "Sahyadri Demo" }).getByRole("region", { name: "Demo data" });
    await panel.getByRole("button", { name: "Load demo data" }).click();
    await panel.getByLabel("Password for the demo users").fill(demoPassword);
    await panel.getByRole("button", { name: "Start loading" }).click();
    await expect(panel.getByRole("progressbar", { name: "Demo data" })).toBeVisible({ timeout: 15_000 });
    await expect(panel).toContainText("The demo data is loaded", { timeout: 150_000 });
    const esha = panel.getByRole("listitem").filter({ hasText: "Esha" });
    await expect(esha).toContainText("Employee");
    const email = (await esha.innerText()).match(/\S+@\S+/)![0];
    const own = await page.context().browser()!.newContext({ baseURL: info.project.use.baseURL });
    const theirs = await own.newPage();
    await theirs.goto("/sign-in");
    await theirs.getByLabel(/email/i).first().fill(email);
    await theirs.getByLabel("Password", { exact: true }).fill(demoPassword);
    await theirs.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(theirs.getByRole("heading", { level: 1 })).toContainText("Esha", { timeout: 20_000 });
    await own.close();
    await page.keyboard.press("Escape");
  }

  // Sign out: the zone is closed again.
  await page.getByRole("button", { name: /session and sign-out/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/platform\/sign-in$/);
  await page.goto("/platform/companies");
  await expect(page).toHaveURL(/\/platform\/sign-in$/);
});
