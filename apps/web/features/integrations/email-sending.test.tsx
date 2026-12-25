// Admin › Integrations › Email sending (IMP-172; owner decision 2026-12-16 item 20, KL-28): off by
// default; turning on needs SMTP and an accepted test; the sender checked before sending; the test
// email; the org admin's lock; and the Integrations card's SMTP states, against the fake API.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { EmailSendingPage } from "./email-sending";
import { draftOf, emailSendingErrors, putOf, statusOf } from "./email-sending-client";
import { cardOf } from "./integrations-logic";
import type { Integration } from "./integrations-client";

const sending = (over: Record<string, unknown> = {}) => ({
  smtpConfigured: true,
  verified: false,
  sendingEnabled: false,
  fromName: null,
  fromAddress: null,
  replyTo: null,
  companyName: "Tidewater Labs",
  deploymentFrom: "hr-portal@mail.tidewater.example",
  fromDomains: ["mail.tidewater.example"],
  lastTest: null,
  source: "Owner decision 2026-12-16 (item 20): email over SMTP set up at deploy time; sending off until the company turns it on",
  settingsVersion: 1,
  version: '"1"',
  ...over,
});
const area = (lock: unknown = null) => ({ data: [{ area: "email", label: "Email sending", lock }] });

describe("email sending rules", () => {
  it("reads blanks as empty, sends them back as null, and checks the sender as the API does", () => {
    const s = sending();
    const d = draftOf(s);
    expect(d).toEqual({ sendingEnabled: false, fromName: "", fromAddress: "", replyTo: "" });
    expect(putOf({ ...d, fromName: "  People Team " })).toEqual({ sendingEnabled: false, fromName: "People Team", fromAddress: null, replyTo: null });
    expect(emailSendingErrors(d, s)).toEqual({});
    expect(Object.keys(emailSendingErrors({ ...d, fromName: "HR <hr@x.example>", fromAddress: "a@b.example, c@d.example", replyTo: "nope" }, s)).sort()).toEqual([
      "fromAddress",
      "fromName",
      "replyTo",
    ]);
    expect(emailSendingErrors({ ...d, fromAddress: "people@elsewhere.example" }, s)).toEqual({ fromAddress: "Use an address at mail.tidewater.example." });
    expect(emailSendingErrors({ ...d, fromAddress: "People@Mail.Tidewater.example" }, s)).toEqual({});
  });

  it("turns on only with SMTP and an accepted test", () => {
    const on = { ...draftOf(sending()), sendingEnabled: true };
    expect(emailSendingErrors(on, sending({ smtpConfigured: false, fromDomains: [] })).sendingEnabled).toMatch(/not set up/);
    expect(emailSendingErrors(on, sending()).sendingEnabled).toMatch(/test email/);
    expect(emailSendingErrors(on, sending({ verified: true }))).toEqual({});
  });

  it("states only what is true", () => {
    expect(statusOf(sending({ smtpConfigured: false })).label).toBe("Not set up");
    expect(statusOf(sending()).label).toBe("Not tested yet");
    expect(statusOf(sending({ verified: true })).label).toBe("Turned off");
    expect(statusOf(sending({ verified: true, sendingEnabled: true })).label).toBe("On");
  });

  it("gives the Integrations card its SMTP states", () => {
    const card = (reason: string, status = "not_configured") =>
      cardOf({ key: "email_delivery", name: "Email delivery", category: "notifications", status, reason, source: "IMP-172" } as Integration);
    expect(card("awaiting_test").status).toBe("Not tested yet");
    expect(card("company_off").status).toBe("Turned off");
    expect(card("smtp_configured", "available")).toMatchObject({ status: "On · SMTP", tone: "ok" });
  });
});

describe("EmailSendingPage", () => {
  it("is off by default, sends a test, and turns on once the server accepted it", async () => {
    let state = sending();
    const { api, calls } = routedApi((c) => {
      if (c.url === "/email-sending" && c.method === "GET") return [200, state];
      if (c.url === "/email-sending/test") {
        state = sending({ lastTest: { status: "accepted", requestedAt: "2026-12-17T05:30:00Z" }, verified: true });
        return [200, { status: "queued" }];
      }
      if (c.url === "/email-sending" && c.method === "PUT") {
        state = sending({ verified: true, sendingEnabled: true, fromName: "Tidewater People Team", source: "Company setting", version: '"2"' });
        return [200, state];
      }
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<EmailSendingPage api={api} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("Not tested yet")).toBeTruthy();
    expect(screen.getByText(/Payslips are never emailed/)).toBeTruthy();
    expect(screen.getByText("No test email yet for this server.")).toBeTruthy();
    const toggle = screen.getByRole("switch", { name: "Send notification emails" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: /Send test email/ }));
    expect((await screen.findByRole("status", { name: "Test email queued" })).textContent).toContain("Test email queued to your own sign-in email");
    expect(await screen.findByText(/Last test: Accepted by the server/)).toBeTruthy();
    const on = screen.getByRole("switch", { name: "Send notification emails" });
    expect((on as HTMLButtonElement).disabled).toBe(false);
    await user.click(on);
    await user.type(screen.getByLabelText("From name"), "Tidewater People Team");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Email sending saved" })).textContent).toContain("Notification emails go out from now on");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.headers.get("If-Match")).toBe('"1"');
    expect(put?.body).toEqual({ sendingEnabled: true, fromName: "Tidewater People Team", fromAddress: null, replyTo: null });
  });

  it("refuses a From address outside the verified domains before sending", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/email-sending" ? [200, sending()] : c.url === "/policy-settings" ? [200, area()] : [500],
    );
    const user = userEvent.setup();
    render(<EmailSendingPage api={api} timeZone="Asia/Kolkata" />);
    await user.type(await screen.findByLabelText("From address"), "people@elsewhere.example");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Use an address at mail.tidewater.example.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("says what the API refused", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/email-sending" && c.method === "PUT")
        return [409, { type: "about:blank", title: "Not verified", status: 409, code: "email_not_verified" }];
      if (c.url === "/email-sending/test") return [429, { type: "about:blank", title: "Too many requests", status: 429 }];
      if (c.url === "/email-sending") return [200, sending({ verified: true })];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    render(<EmailSendingPage api={api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("switch", { name: "Send notification emails" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Send a test email and check it arrives");
    await user.click(screen.getByRole("button", { name: /Send test email/ }));
    expect((await screen.findByRole("alert")).textContent).not.toBe("");
  });

  it("without SMTP offers no test and keeps sending off", async () => {
    const { api } = routedApi((c) =>
      c.url === "/email-sending"
        ? [200, sending({ smtpConfigured: false, deploymentFrom: null, fromDomains: [] })]
        : c.url === "/policy-settings"
          ? [200, area()]
          : [500],
    );
    render(<EmailSendingPage api={api} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("Not set up")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Send test email/ })).toBeNull();
    expect((screen.getByRole("switch", { name: "Send notification emails" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is read-only while an org admin's lock holds", async () => {
    const { api } = routedApi((c) =>
      c.url === "/email-sending"
        ? [200, sending({ verified: true })]
        : c.url === "/policy-settings"
          ? [200, area({ lockedBy: "Riya Admin", lockedAt: "2026-12-15T05:00:00Z", reason: "Sender agreed with HR" })]
          : [500],
    );
    render(<EmailSendingPage api={api} timeZone="Asia/Kolkata" />);
    expect((await screen.findByRole("note")).textContent).toContain("Locked by Riya Admin: Sender agreed with HR");
    expect((screen.getByLabelText("From name") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("shows the API's refusal to read", async () => {
    const { api } = routedApi(() => [403]);
    render(<EmailSendingPage api={api} timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
