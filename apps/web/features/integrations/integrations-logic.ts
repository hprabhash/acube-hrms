// What each integration card says (IMP-151; Integrations.dc.html L1179-1184, L2247-2254). Only
// what is true: no sample "Connected" states, no "Configure", "Connect", "Upload" or "API keys"
// (IMP-074; BR-INT-001; the owner's first-release decision, item 20, IMP-153). Every card that is not
// available names its reason and source.
import type { Integration } from "./integrations-client";

type Key = Integration["key"];
type Tone = "ok" | "info" | "neutral";

export const CATEGORY: Record<Integration["category"], string> = {
  sign_in: "Sign-in",
  notifications: "Notifications",
  payroll: "Payroll",
  attendance: "Attendance",
  compliance: "Compliance",
  work: "Timesheets",
};

/** Initials for the card's tile. */
export const INITIALS: Record<Key, string> = {
  google_sign_in: "G",
  email_delivery: "@",
  bank_advice: "BA",
  microsoft_sign_in: "M",
  microsoft_teams: "T",
  slack: "S",
  essl_biometric: "eS",
  hdfc_salary_file: "HD",
  traces: "TR",
  jira_cloud: "J",
};

/** Each provider's tile colour token (tokens.css; UX-B-038). */
export const TILE: Record<Key, string> = {
  google_sign_in: "var(--ac-provider-google)",
  email_delivery: "var(--ac-provider-email)",
  bank_advice: "var(--ac-provider-bank)",
  microsoft_sign_in: "var(--ac-provider-microsoft)",
  microsoft_teams: "var(--ac-provider-teams)",
  slack: "var(--ac-provider-slack)",
  essl_biometric: "var(--ac-provider-essl)",
  hdfc_salary_file: "var(--ac-provider-hdfc)",
  traces: "var(--ac-provider-traces)",
  jira_cloud: "var(--ac-provider-jira)",
};

/** What the integration does, in one sentence; for one not available, what it would do. */
const WHAT: Record<Key, string> = {
  google_sign_in: "People sign in with the Google account linked to their sign-in. An email at your domain never lets anyone in by itself.",
  email_delivery: "The emails the portal sends: notifications, invitations and password resets.",
  bank_advice: "A generic bank advice file of each payroll run's salary payments. The portal makes no payment.",
  microsoft_sign_in: "Signing in with Microsoft 365 work accounts.",
  microsoft_teams: "Notifications as Microsoft Teams messages.",
  slack: "Notifications as Slack messages.",
  essl_biometric: "Attendance punches from eSSL biometric devices.",
  hdfc_salary_file: "The salary upload file in HDFC Bank's own format.",
  traces: "TDS certificates and returns from the Income Tax TRACES portal.",
  jira_cloud: "Picking Jira issues when logging time.",
};

const WHY: Partial<Record<Integration["reason"], string>> = {
  deferred: "Planned for a later release.",
  blocked: "Waiting for the owner's decision on which integrations come first.",
  not_planned: "Not planned: timesheets keep the Jira reference as plain text.",
  // IMP-153 (owner decision 2026-12-16, item 20).
  not_in_first_release: "Not in the first release, by the owner's decision.",
};

export type Card = {
  status: string;
  tone: Tone;
  description: string;
  /** The footer line: the card's detail, or the reason and its source. */
  detail: string;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function cardOf(i: Integration): Card {
  const description = WHAT[i.key];
  if (i.status === "not_available") {
    return { status: "Not available", tone: "neutral", description: `${description} ${WHY[i.reason] ?? ""}`.trim(), detail: `Source: ${i.source}` };
  }
  switch (i.key) {
    case "google_sign_in": {
      const linked = plural(i.google?.linkedUsers ?? 0, "person has", "people have");
      if (i.reason === "operator_setup") return { status: "Not set up", tone: "info", description, detail: "Set up by the operator" };
      if (i.reason === "company_off") return { status: "Turned off", tone: "neutral", description, detail: `${linked} Google linked` };
      // D-36b: with no company domain listed, nobody signs in with Google.
      if (i.reason === "no_domains")
        return {
          status: "Needs a domain",
          tone: "info",
          description: `${description} Add your company's email domain below; personal Google accounts are never accepted.`,
          detail: `${linked} Google linked`,
        };
      return { status: "On", tone: "ok", description, detail: `${linked} Google linked` };
    }
    case "email_delivery": {
      const d = i.email?.deliveries;
      const days = i.email?.days ?? 7;
      const why = d ? notSentReasons(d.suppressedBy) : "";
      const detail = d
        ? `Last ${days} days: ${d.accepted + d.delivered} sent, ${d.queued} waiting, ${d.failed + d.bounced} failed, ${d.suppressed} not sent${why ? ` (${why})` : ""}`
        : "";
      if (i.reason === "console_demo")
        return { status: "Demo console", tone: "info", description: `${description} They go to the demo console; no email provider is connected.`, detail };
      // IMP-172: the operator's SMTP server; "On" only after an accepted test and the company's switch.
      if (i.reason === "smtp_configured")
        return { status: "On · SMTP", tone: "ok", description: `${description} They go through your SMTP server.`, detail };
      if (i.reason === "awaiting_test")
        return {
          status: "Not tested yet",
          tone: "info",
          description: `${description} SMTP is set up; send a test email in Email sending before turning sending on.`,
          detail: detail ? `${detail} · Test in Email sending` : "Test in Email sending",
        };
      if (i.reason === "company_off")
        return {
          status: "Turned off",
          tone: "neutral",
          description: `${description} SMTP is set up and tested, but sending is off, so no notification email is sent; notifications still show in the portal.`,
          detail: detail ? `${detail} · Turn on in Email sending` : "Turn on in Email sending",
        };
      return {
        status: "Not set up",
        tone: "info",
        description: `${description} No outgoing email is set up, so none is sent; notifications still show in the portal.`,
        detail: detail ? `${detail} · Set up by the operator` : "Set up by the operator",
      };
    }
    default:
      return { status: "Available", tone: "ok", description, detail: "Exported from an approved or paid payroll run" };
  }
}

/** Why emails were not sent, each reason with a count (D-09 adds a disabled sign-in and a suspended company). */
const NOT_SENT: [keyof NotSentCounts, string][] = [
  ["companySwitch", "category turned off"],
  ["templateSwitch", "template turned off"],
  ["preference", "personal preference"],
  ["notConfigured", "email not set up"],
  ["sendingOff", "sending turned off"],
  ["userDisabled", "sign-in disabled"],
  ["companySuspended", "company suspended"],
];
type NotSentCounts = { companySwitch: number; templateSwitch: number; preference: number; notConfigured: number; sendingOff: number; userDisabled: number; companySuspended: number };

export function notSentReasons(by: NotSentCounts): string {
  return NOT_SENT.filter(([k]) => by[k] > 0)
    .map(([k, label]) => `${by[k]} ${label}`)
    .join(", ");
}
