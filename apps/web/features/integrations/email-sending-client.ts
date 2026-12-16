// Browser calls and form rules for Email sending (IMP-172; owner decision 2026-12-16 item 20, KL-28).
// Every answer goes through the shared result mapping (lib/api-result.ts). The SMTP server and its
// credentials are the operator's: the page never sees them.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type EmailSending = Schemas["EmailSending"];
export type EmailSendingPut = Schemas["EmailSendingPut"];
export type EmailTestSent = Schemas["EmailTestSent"];

export const getEmailSending = (api: ApiClient) =>
  call<EmailSending>(() => api.GET("/email-sending"));
export const saveEmailSending = (api: ApiClient, body: EmailSendingPut, etag: string) =>
  call<EmailSending>(() =>
    api.PUT("/email-sending", { params: { header: { "If-Match": etag } }, body }),
  );
export const sendEmailTest = (api: ApiClient) =>
  call<EmailTestSent>(() => api.POST("/email-sending/test"));

/** The form as typed. */
export type EmailSendingDraft = {
  sendingEnabled: boolean;
  fromName: string;
  fromAddress: string;
  replyTo: string;
};

export function draftOf(s: EmailSending): EmailSendingDraft {
  return {
    sendingEnabled: s.sendingEnabled,
    fromName: s.fromName ?? "",
    fromAddress: s.fromAddress ?? "",
    replyTo: s.replyTo ?? "",
  };
}

// One plain address, as the API checks it (it checks again).
const ADDRESS =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export const domainOf = (address: string) =>
  address.slice(address.lastIndexOf("@") + 1).toLowerCase();

/** The form's problems by field, as the API checks them (it checks again). */
export function emailSendingErrors(
  d: EmailSendingDraft,
  s: Pick<EmailSending, "smtpConfigured" | "verified" | "sendingEnabled" | "fromDomains">,
): Record<string, string> {
  const e: Record<string, string> = {};
  const name = d.fromName.trim();
  if ([...name].length > 80) e.fromName = "Use at most 80 characters.";
  // eslint-disable-next-line no-control-regex
  else if (/[\u0000-\u001f\u007f<>"\\]/.test(name))
    e.fromName = "Use letters, digits, spaces and simple punctuation only.";
  const from = d.fromAddress.trim();
  if (from && (from.length > 254 || !ADDRESS.test(from)))
    e.fromAddress = "Enter one email address, such as people@example.com.";
  else if (from && s.smtpConfigured && !s.fromDomains.includes(domainOf(from)))
    e.fromAddress = `Use an address at ${s.fromDomains.join(" or ")}.`;
  const reply = d.replyTo.trim();
  if (reply && (reply.length > 254 || !ADDRESS.test(reply)))
    e.replyTo = "Enter one email address, such as people@example.com.";
  if (d.sendingEnabled && !s.sendingEnabled) {
    if (!s.smtpConfigured)
      e.sendingEnabled = "Outgoing email is not set up by the operator yet.";
    else if (!s.verified)
      e.sendingEnabled = "Send a test email and check it arrives first.";
  }
  return e;
}

/** The request body of a checked draft: blanks are null. */
export function putOf(d: EmailSendingDraft): EmailSendingPut {
  const blank = (v: string) => (v.trim() === "" ? null : v.trim());
  return {
    sendingEnabled: d.sendingEnabled,
    fromName: blank(d.fromName),
    fromAddress: blank(d.fromAddress),
    replyTo: blank(d.replyTo),
  };
}

/** The status line of the page: what is true today. */
export function statusOf(s: EmailSending): { label: string; tone: "ok" | "info" | "neutral"; text: string } {
  if (!s.smtpConfigured)
    return {
      label: "Not set up",
      tone: "info",
      text: "The operator has not set up an SMTP server, so no email is sent. Notifications still show in the portal.",
    };
  if (!s.verified)
    return {
      label: "Not tested yet",
      tone: "info",
      text: "SMTP is set up. Send a test email to yourself and check it arrives before turning sending on.",
    };
  if (!s.sendingEnabled)
    return {
      label: "Turned off",
      tone: "neutral",
      text: "SMTP is set up and tested. Sending is off, so no notification email is sent. Invitations and password resets still go.",
    };
  return { label: "On", tone: "ok", text: "Notification emails go through your SMTP server." };
}

export const TEST_STATUS: Record<NonNullable<EmailSending["lastTest"]>["status"], string> = {
  queued: "Waiting to be sent",
  accepted: "Accepted by the server",
  failed: "Failed",
};
