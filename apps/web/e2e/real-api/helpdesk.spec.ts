import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";

// The help desk against the real API (HELP-001; IMP-117, IMP-118): Tara raises an IT ticket; Irfan,
// the IT handler, picks it up and asks her a question; Tara replies; Irfan resolves it with a note;
// Tara reopens it. Each browser project works in its own company (apitest.SeedBrowser,
// seedBrowserHelpdesk). Irfan's queue also holds demo IT tickets, so Tara's is found by the number
// the confirmation gives. Synthetic data only; the subject carries the run. One sign-in each keeps
// both identifiers under the sign-in limit.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { requester: "tara@tenant-a.example", handler: "itdesk@tenant-a.example" }
    : { requester: "tara@tenant-b.example", handler: "itdesk@tenant-b.example" };

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
}

async function as(browser: Browser, identifier: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, identifier);
  return page;
}

/** Shows every ticket in the table, then opens one by its number. */
async function openTicket(main: Locator, table: string, number: string) {
  await main.getByRole("radio", { name: /^All/ }).click({ timeout: 15_000 });
  await main.getByRole("table", { name: table }).getByRole("button", { name: `Open ${number}` }).click({ timeout: 15_000 });
}

test("Tara raises a ticket, IT asks, she replies, IT resolves and she reopens it", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const c = company(info.project.name);
  const subject = `Laptop will not wake from sleep ${Date.now().toString(36).toUpperCase()}`;

  // Tara raises it from the VPN or network topic, as urgent.
  const tara = await as(browser, c.requester);
  const tm = tara.getByRole("main");
  await tara.goto("/helpdesk");
  await tm.getByRole("button", { name: "Raise a ticket" }).click({ timeout: 15_000 });
  const form = tara.getByRole("dialog", { name: "Raise a ticket" });
  await expect(form.getByRole("radio", { name: "IT", exact: true })).toHaveAttribute("aria-checked", "true");
  await form.getByLabel(/^Subject/).fill(subject);
  await form.getByLabel(/^Details/).fill("Since this morning the laptop stays black after closing the lid. A restart brings it back.");
  await form.getByRole("radio", { name: "Urgent" }).click();
  await form.getByRole("button", { name: "Submit ticket" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  const raised = tara.getByRole("status", { name: /^HD-\d{4}-\d{4,} raised$/ });
  await expect(raised).toContainText("The IT team's target for an urgent ticket is", { timeout: 15_000 });
  const number = /HD-\d{4}-\d{4,}/.exec((await raised.textContent()) ?? "")![0];
  await expect(tm.getByRole("table", { name: "My tickets" }).getByRole("button", { name: `Open ${number}` })).toBeVisible({ timeout: 15_000 });

  // Irfan picks it up from his queue and asks a question.
  const irfan = await as(browser, c.handler);
  const im = irfan.getByRole("main");
  await irfan.goto("/helpdesk/queue");
  await openTicket(im, "Ticket queue", number);
  let sheet = irfan.getByRole("dialog", { name: subject });
  await sheet.getByRole("button", { name: "Assign to me" }).click({ timeout: 15_000 });
  // The outcome is a toast (D-68), outside the sheet.
  await expect(irfan.getByRole("status", { name: "Assigned to you" })).toBeVisible({ timeout: 15_000 });
  await sheet.getByRole("button", { name: "Ask requester" }).click();
  const ask = irfan.getByRole("dialog", { name: /^Ask / });
  await ask.getByLabel(/^Question/).fill("Which laptop model is it, and is it on the latest BIOS?");
  await ask.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(irfan.getByRole("status", { name: "Asked Tara for details" })).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByText("Waiting on requester").first()).toBeVisible();

  // Tara sees the question and replies; the ticket is back in progress.
  await tara.reload();
  await openTicket(tm, "My tickets", number);
  sheet = tara.getByRole("dialog", { name: subject });
  await expect(sheet.getByText("Waiting for your reply")).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByText(/latest BIOS/)).toBeVisible();
  await sheet.getByRole("button", { name: "Add a reply" }).click();
  const reply = tara.getByRole("dialog", { name: "Add a reply" });
  await reply.getByLabel(/^Message/).fill("A ThinkPad T14, BIOS updated last month.");
  await reply.getByRole("button", { name: "Send reply" }).click();
  await expect(tara.getByRole("status", { name: "Reply sent" })).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByText("In progress").first()).toBeVisible({ timeout: 15_000 });

  // Irfan resolves it with a note.
  await irfan.reload();
  await openTicket(im, "Ticket queue", number);
  sheet = irfan.getByRole("dialog", { name: subject });
  await sheet.getByRole("button", { name: "Resolve" }).click({ timeout: 15_000 });
  const resolve = irfan.getByRole("dialog", { name: `Resolve ${number}` });
  await resolve.getByLabel(/^Resolution note/).fill("Rolled back the power driver; sleep works again.");
  await resolve.getByRole("button", { name: "Resolve ticket" }).click();
  await expect(irfan.getByRole("status", { name: "Resolved" })).toContainText("can reopen it until", { timeout: 15_000 });
  await expect(sheet.getByRole("button", { name: "Reopen" })).toBeFocused({ timeout: 15_000 });

  // Tara finds it resolved and reopens it.
  await tara.reload();
  await openTicket(tm, "My tickets", number);
  sheet = tara.getByRole("dialog", { name: subject });
  await sheet.getByRole("tab", { name: /^Conversation/ }).click({ timeout: 15_000 });
  await expect(sheet.getByText("Rolled back the power driver; sleep works again.")).toBeVisible({ timeout: 15_000 });
  await sheet.getByRole("button", { name: "Reopen" }).click();
  await expect(tara.getByRole("status", { name: `${number} reopened` })).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByRole("button", { name: "Close ticket" })).toBeVisible({ timeout: 15_000 });
});
