import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

// Security requests against the real API (04-04; IMP-200, IMP-198/199, KL-75; v16 11.7): an
// organisation administrator, signed in with two-step, grants HR to a colleague, which becomes a
// request; they may cancel it but not approve it; a second administrator approves it in their own
// browser, and the colleague then holds HR. Each project works in its own company (seeded by
// apitest.SeedBrowser: secadmin1@, secadmin2@ and sectarget@). Synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";
// apitest.SecAdmin1TOTP and SecAdmin2TOTP: fictional keys.
const KEYS = { secadmin1: "MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U", secadmin2: "OV3XQ6LBMJRWIZLGM5UGS2TLNRWW433Q" };

const domain = (project: string) => (project.startsWith("desktop") ? "tenant-a.example" : "tenant-b.example");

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

async function signInWithCode(page: Page, email: string, key: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Authenticator code").fill(totp(key));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function openSekar(page: Page) {
  await page.goto("/admin/users?tab=people");
  const main = page.getByRole("main");
  await main.getByLabel("Search people").fill("Sekar");
  await main.getByRole("button", { name: "Search" }).click();
  await main.getByRole("button", { name: "Open Sekar Target" }).click();
  return main.getByRole("region", { name: "Sekar Target's access" });
}

test("a sensitive grant waits for a second administrator, who approves it", async ({ page, browser }, info) => {
  test.setTimeout(150_000);
  const d = domain(info.project.name);

  // The first administrator asks for HR: a request, not a grant.
  await signInWithCode(page, `secadmin1@${d}`, KEYS.secadmin1);
  let panel = await openSekar(page);
  await panel.getByRole("button", { name: "Grant role" }).click();
  const dialog = page.getByRole("dialog", { name: "Grant a role" });
  const label = await dialog.getByRole("option", { name: /^HR · version/ }).textContent();
  await dialog.getByLabel("Role").selectOption({ label: label ?? "HR" });
  await expect(dialog.getByText("Needs a second approval")).toBeVisible();
  await dialog.getByRole("button", { name: "Request approval" }).click();
  await expect(dialog).toBeHidden();
  await expect(panel.getByRole("status")).toContainText("under Security requests");
  await expect(panel.getByRole("table", { name: "Grants" }).getByRole("row", { name: /HR/ })).toHaveCount(0);

  // The requester may cancel, never approve.
  await page.goto("/admin/users?tab=requests");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Review Grant HR to Sekar Target" }).click();
  let sheet = page.getByRole("dialog", { name: "Grant HR to Sekar Target" });
  await expect(sheet.getByText("You requested this, so you can't approve it. You can cancel it.")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Cancel request" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // The second administrator approves it in their own browser.
  const other = await browser.newContext();
  const second = await other.newPage();
  await signInWithCode(second, `secadmin2@${d}`, KEYS.secadmin2);
  await second.goto("/admin/users?tab=requests");
  const main2 = second.getByRole("main");
  await main2.getByRole("button", { name: "Review Grant HR to Sekar Target" }).click();
  sheet = second.getByRole("dialog", { name: "Grant HR to Sekar Target" });
  await expect(sheet.getByText(/^Approval binds role version \d+$/)).toBeVisible();
  await sheet.getByRole("button", { name: "Approve" }).click();
  await expect(main2.getByRole("status")).toContainText("Approved. Sekar Target now has HR.");
  await expect(main2.getByText("No pending security requests")).toBeVisible();
  await other.close();

  // Sekar now holds HR.
  panel = await openSekar(page);
  await expect(panel.getByRole("table", { name: "Grants" }).getByRole("row", { name: /HR/ })).toBeVisible();
});
