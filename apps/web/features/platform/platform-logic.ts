// The platform zone's pure rules (IMP-130). The platform reads company records, counts and days
// only (X-23, PLAT-004, PLAT-006): nothing here handles a company's people.
import type { PlatformOverview, Tenant } from "./platform-client";

/** The platform shell's navigation: exactly these three (16-06-c1). */
export const PLATFORM_NAV = [
  { label: "Overview", href: "/platform" },
  { label: "Companies", href: "/platform/companies" },
  { label: "Audit log", href: "/platform/audit" },
] as const;

/** A URL-safe company slug from its name (the contract's pattern, at most 63 characters). */
export function slugFromName(name: string): string {
  let s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (s.length > 63) s = s.slice(0, 63).replace(/-[^-]*$/, "").replace(/-+$/, "") || s.slice(0, 63).replace(/-+$/, "");
  return s;
}

/** A proposed employee-ID prefix: the initials of up to three words, or a one-word name's first three. */
export function prefixFromName(name: string): string {
  const words = name
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => /^[A-Z]/.test(w));
  const p = words.length >= 2 ? words.slice(0, 3).map((w) => w[0]).join("") : (words[0] ?? "").slice(0, 3);
  return /^[A-Z][A-Z0-9]{1,9}$/.test(p) ? p : "";
}

export interface CompanyForm {
  name: string;
  legalName: string;
  slug: string;
  employeeIdPrefix: string;
  timezone: string;
  adminName: string;
  adminEmail: string;
  /** D-86: a demo company, which can receive demo data; set only when it is created. */
  demo: boolean;
}

export type CompanyErrors = Partial<Record<keyof CompanyForm, string>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The add-company form's checks, the contract's rules in words. */
export function validateCompany(f: CompanyForm): CompanyErrors {
  const e: CompanyErrors = {};
  const name = f.name.trim();
  if (!name) e.name = "Company name is required.";
  else if (name.length > 200) e.name = "Use at most 200 characters.";
  if (f.legalName.trim().length > 300) e.legalName = "Use at most 300 characters.";
  if (!f.slug.trim()) e.slug = "Address name is required.";
  else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.slug) || f.slug.length > 63) e.slug = "Use lower-case letters, digits and single hyphens.";
  if (!f.employeeIdPrefix.trim()) e.employeeIdPrefix = "Employee ID prefix is required.";
  else if (!/^[A-Z][A-Z0-9]{1,9}$/.test(f.employeeIdPrefix)) e.employeeIdPrefix = "Use 2 to 10 capital letters or digits, starting with a letter.";
  if (!f.timezone.trim()) e.timezone = "Time zone is required.";
  const admin = f.adminName.trim();
  if (!admin) e.adminName = "First administrator's name is required.";
  else if (admin.length > 200) e.adminName = "Use at most 200 characters.";
  const email = f.adminEmail.trim();
  if (!email) e.adminEmail = "First administrator's email is required.";
  else if (!EMAIL.test(email) || email.length > 320) e.adminEmail = "Enter an email address.";
  return e;
}

export type StatusFilter = "all" | "active" | "suspended";

/** The companies a status and a search (name, address name or prefix) leave. */
export function filterCompanies(list: Tenant[], status: StatusFilter, query: string): Tenant[] {
  const q = query.trim().toLowerCase();
  return list.filter(
    (t) =>
      (status === "all" || t.status === status) &&
      (!q || t.name.toLowerCase().includes(q) || t.slug.includes(q) || t.employeeIdPrefix.toLowerCase().includes(q)),
  );
}

export interface AttentionItem {
  id: string;
  text: string;
  href: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What needs the platform now, from the overview's counts (never a person). */
export function attentionItems(o: PlatformOverview): AttentionItem[] {
  const out: AttentionItem[] = [];
  for (const c of o.companies) {
    const href = `/platform/companies?company=${encodeURIComponent(c.id)}`;
    if (c.firstAdminPending && c.status === "active")
      out.push({ id: `pending-${c.id}`, text: `${c.name}: the first administrator hasn't accepted the invitation`, href });
    if (c.status === "suspended") out.push({ id: `suspended-${c.id}`, text: `${c.name} is suspended`, href });
    if (c.openRequests > 0) out.push({ id: `requests-${c.id}`, text: `${c.name}: ${plural(c.openRequests, "open request", "open requests")}`, href });
  }
  const s = o.security;
  if (s.lockedAdmins > 0) out.push({ id: "locked", text: `${plural(s.lockedAdmins, "platform admin is", "platform admins are")} locked out`, href: "/platform/audit" });
  const without = s.admins - s.adminsWithTwoStep;
  if (without > 0) out.push({ id: "no-2fa", text: `${plural(without, "platform admin has", "platform admins have")} no authenticator`, href: "/platform/audit" });
  // Z-09c (D-08): the platform's security alerts; the urgent ones first.
  if (s.urgentAlerts24h > 0)
    out.push({ id: "urgent-alerts", text: `${plural(s.urgentAlerts24h, "urgent security alert", "urgent security alerts")} in the last 24 hours`, href: "/platform/audit" });
  if (s.alerts24h > 0)
    out.push({ id: "alerts", text: `${plural(s.alerts24h, "security alert", "security alerts")} in the last 24 hours`, href: "/platform/audit" });
  if (s.failedSignIns24h > 0)
    out.push({ id: "failed", text: `${plural(s.failedSignIns24h, "failed platform sign-in", "failed platform sign-ins")} in the last 24 hours`, href: "/platform/audit" });
  return out;
}

const ACTIONS: Record<string, string> = {
  "platform.tenant_created": "Company created",
  "platform.tenant_suspended": "Company suspended",
  "platform.tenant_reactivated": "Company reactivated",
  "platform.first_admin_invitation_reissued": "First admin's invitation re-issued",
  "platform.second_admin_fulfilled": "Second admin request fulfilled",
  "platform.suspension_request_actioned": "Suspension request actioned",
  "platform.suspension_request_dismissed": "Suspension request dismissed",
  "platform.sign_in_succeeded": "Signed in",
  "platform.sign_in_failed": "Sign-in failed",
  "platform.signed_out": "Signed out",
  "platform.two_step_succeeded": "Two-step verified",
  "platform.two_step_failed": "Two-step code refused",
  "platform.totp_enrolment_started": "Authenticator set-up started",
  "platform.totp_enabled": "Authenticator set up",
  "platform.totp_enrolment_failed": "Authenticator set-up refused",
  "platform.recovery_codes_regenerated": "Recovery codes regenerated",
  "platform.recovery_code_used": "Recovery code used",
};

/** A security alert (platform.security_alert, Z-09c, D-08) in words, from its kind and counts only. */
function securityAlertLabel(details: Record<string, unknown>): string {
  const count = typeof details.count === "number" ? details.count : null;
  const minutes = typeof details.minutes === "number" ? details.minutes : null;
  switch (details.kind) {
    case "platform_lockout":
      return "Security alert: a platform admin was locked out";
    case "unknown_sign_ins":
      return count !== null && minutes !== null
        ? `Security alert: ${count} sign-ins for accounts that do not exist from one address within ${minutes} minutes`
        : "Security alert: many sign-ins for accounts that do not exist from one address";
    case "tenant_binding_refused":
      return "Urgent security alert: a request was refused for reaching outside its company";
    case "stored_file_stuck": // Z-91a (KL-172; migration 00227)
      return `Operations alert: a deleted file's stored copy could not be removed after ${count ?? 10} tries; it needs the operator`;
    default:
      return "Security alert";
  }
}

/** An audit action in words; an unknown one as it is. A security alert reads its details. */
export function auditActionLabel(action: string, details: Record<string, unknown> = {}): string {
  if (action === "platform.security_alert") return securityAlertLabel(details);
  return ACTIONS[action] ?? action;
}

/** Who acted: the platform admin; the system for an alert; otherwise an unknown account. */
export function auditActor(e: { action: string; admin: { displayName: string } | null }): string {
  if (e.admin) return e.admin.displayName;
  return e.action === "platform.security_alert" ? "System" : "Unknown account";
}

/** The time zones offered when adding a company; any IANA zone is accepted by the API. */
export const TIME_ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "UTC"];
