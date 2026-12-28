// The platform zone's pure rules (IMP-130): what the add-company form proposes and checks, what
// needs attention on the overview, how audit actions read, and the companies filter. Synthetic data.
import { describe, expect, it } from "vitest";
import {
  attentionItems,
  auditActionLabel,
  auditActor,
  filterCompanies,
  PLATFORM_NAV,
  prefixFromName,
  slugFromName,
  validateCompany,
  type CompanyForm,
} from "./platform-logic";
import type { PlatformOverview, Tenant } from "./platform-client";

describe("PLATFORM_NAV", () => {
  it("has exactly Overview, Companies and Audit log (16-06-c1)", () => {
    expect(PLATFORM_NAV.map((n) => [n.label, n.href])).toEqual([
      ["Overview", "/platform"],
      ["Companies", "/platform/companies"],
      ["Audit log", "/platform/audit"],
    ]);
  });
});

describe("slugFromName", () => {
  it("lower-cases and joins words with hyphens", () => {
    expect(slugFromName("Kestrel Labs Pvt. Ltd.")).toBe("kestrel-labs-pvt-ltd");
    expect(slugFromName("  Banyan   Retail & Co ")).toBe("banyan-retail-co");
  });
  it("drops letters outside a to z and digits", () => {
    expect(slugFromName("Café Ārogya 24x7")).toBe("caf-rogya-24x7");
    expect(slugFromName("!!!")).toBe("");
  });
  it("keeps to 63 characters without a trailing hyphen", () => {
    const s = slugFromName("word ".repeat(30));
    expect(s.length).toBeLessThanOrEqual(63);
    expect(s).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe("prefixFromName", () => {
  it("takes the initials of up to three words", () => {
    expect(prefixFromName("Res HealthCare Private Limited")).toBe("RHP");
    expect(prefixFromName("Kestrel Labs")).toBe("KL");
  });
  it("takes the first three letters of a single word", () => {
    expect(prefixFromName("Tidewater")).toBe("TID");
  });
  it("skips words that do not start with a letter, and returns nothing it cannot make valid", () => {
    expect(prefixFromName("9 Lives")).toBe("LIV");
    expect(prefixFromName("")).toBe("");
    expect(prefixFromName("42 7")).toBe("");
    expect(prefixFromName("A")).toBe("");
  });
});

const valid: CompanyForm = {
  name: "Kestrel Labs",
  legalName: "",
  slug: "kestrel-labs",
  employeeIdPrefix: "KST",
  timezone: "Asia/Kolkata",
  adminName: "Kavya Rao",
  adminEmail: "kavya.rao@kestrel.example",
  demo: false,
};

describe("validateCompany", () => {
  it("accepts a complete form", () => {
    expect(validateCompany(valid)).toEqual({});
  });
  it("names each missing required field", () => {
    expect(validateCompany({ ...valid, name: " ", slug: "", employeeIdPrefix: "", timezone: "", adminName: "", adminEmail: "" })).toEqual({
      name: "Company name is required.",
      slug: "Address name is required.",
      employeeIdPrefix: "Employee ID prefix is required.",
      timezone: "Time zone is required.",
      adminName: "First administrator's name is required.",
      adminEmail: "First administrator's email is required.",
    });
  });
  it("checks the contract's formats", () => {
    const e = validateCompany({ ...valid, slug: "Kestrel_Labs", employeeIdPrefix: "K-1", adminEmail: "kavya" });
    expect(e.slug).toBe("Use lower-case letters, digits and single hyphens.");
    expect(e.employeeIdPrefix).toBe("Use 2 to 10 capital letters or digits, starting with a letter.");
    expect(e.adminEmail).toBe("Enter an email address.");
    expect(validateCompany({ ...valid, name: "x".repeat(201) }).name).toBe("Use at most 200 characters.");
  });
});

const tenant = (id: string, name: string, status: "active" | "suspended", slug = name.toLowerCase()): Tenant => ({
  id,
  name,
  legalName: null,
  slug,
  employeeIdPrefix: name.slice(0, 3).toUpperCase(),
  status,
  timezone: "Asia/Kolkata",
  suspendedAt: status === "suspended" ? "2026-12-01T05:00:00Z" : null,
  createdAt: "2026-11-01T05:00:00Z",
  demo: false,
});

describe("filterCompanies", () => {
  const list = [tenant("1", "Kestrel", "active"), tenant("2", "Banyan", "suspended"), tenant("3", "Tidewater", "active", "tide")];
  it("filters by status and searches name, slug and prefix", () => {
    expect(filterCompanies(list, "all", "").map((t) => t.id)).toEqual(["1", "2", "3"]);
    expect(filterCompanies(list, "suspended", "").map((t) => t.id)).toEqual(["2"]);
    expect(filterCompanies(list, "active", "tide").map((t) => t.id)).toEqual(["3"]);
    expect(filterCompanies(list, "all", "BAN").map((t) => t.id)).toEqual(["2"]);
  });
});

const overview = (o: Partial<PlatformOverview> = {}): PlatformOverview => ({
  totals: { companies: 3, active: 2, suspended: 1, employees: 40, activeUsers: 12, openRequests: 0 },
  companies: [
    { id: "1", name: "Kestrel Labs", status: "active", createdAt: "2026-12-01T00:00:00Z", suspendedAt: null, employees: 0, activeUsers: 0, lastSignInOn: null, openRequests: 0, firstAdminPending: true, reissueAvailableAt: "2026-12-01T00:00:00Z" },
    { id: "2", name: "Banyan Retail", status: "suspended", createdAt: "2026-11-01T00:00:00Z", suspendedAt: "2026-12-02T00:00:00Z", employees: 10, activeUsers: 0, lastSignInOn: "2026-11-30", openRequests: 2, firstAdminPending: false, reissueAvailableAt: null },
  ],
  security: { admins: 2, adminsWithTwoStep: 1, lockedAdmins: 1, failedSignIns24h: 4, alerts24h: 3, urgentAlerts24h: 1 },
  recentEvents: [],
  ...o,
});

describe("attentionItems", () => {
  it("lists what needs the platform, from counts only", () => {
    expect(attentionItems(overview()).map((a) => a.text)).toEqual([
      "Kestrel Labs: the first administrator hasn't accepted the invitation",
      "Banyan Retail is suspended",
      "Banyan Retail: 2 open requests",
      "1 platform admin is locked out",
      "1 platform admin has no authenticator",
      "1 urgent security alert in the last 24 hours",
      "3 security alerts in the last 24 hours",
      "4 failed platform sign-ins in the last 24 hours",
    ]);
  });
  it("is empty when nothing needs attention", () => {
    expect(
      attentionItems(overview({ companies: [], security: { admins: 1, adminsWithTwoStep: 1, lockedAdmins: 0, failedSignIns24h: 0, alerts24h: 0, urgentAlerts24h: 0 } })),
    ).toEqual([]);
  });
});

describe("auditActionLabel", () => {
  it("reads the platform's actions in words", () => {
    expect(auditActionLabel("platform.tenant_created")).toBe("Company created");
    expect(auditActionLabel("platform.tenant_suspended")).toBe("Company suspended");
    expect(auditActionLabel("platform.tenant_reactivated")).toBe("Company reactivated");
    expect(auditActionLabel("platform.first_admin_invitation_reissued")).toBe("First admin's invitation re-issued");
    expect(auditActionLabel("platform.sign_in_failed")).toBe("Sign-in failed");
    expect(auditActionLabel("platform.totp_enrolment_failed")).toBe("Authenticator set-up refused");
  });
  it("reads a security alert from its kind, never a person (Z-09c, D-08)", () => {
    expect(auditActionLabel("platform.security_alert", { kind: "platform_lockout" })).toBe("Security alert: a platform admin was locked out");
    expect(auditActionLabel("platform.security_alert", { kind: "unknown_sign_ins", count: 50, minutes: 10 })).toBe(
      "Security alert: 50 sign-ins for accounts that do not exist from one address within 10 minutes",
    );
    expect(auditActionLabel("platform.security_alert", { kind: "tenant_binding_refused", urgent: true })).toBe(
      "Urgent security alert: a request was refused for reaching outside its company",
    );
    // Z-91a (KL-172): a deleted file's stored copy the sweeper gave up on after ten tries.
    expect(auditActionLabel("platform.security_alert", { kind: "stored_file_stuck", count: 10 })).toBe(
      "Operations alert: a deleted file's stored copy could not be removed after 10 tries; it needs the operator",
    );
    expect(auditActionLabel("platform.security_alert", { kind: "something_new" })).toBe("Security alert");
  });
  it("names the system as the actor of an event without a platform admin", () => {
    expect(auditActor({ action: "platform.security_alert", admin: null })).toBe("System");
    expect(auditActor({ action: "platform.sign_in_failed", admin: null })).toBe("Unknown account");
    expect(auditActor({ action: "platform.tenant_created", admin: { id: "1", displayName: "Ops One" } as never })).toBe("Ops One");
  });
  it("shows an unknown action as it is", () => {
    expect(auditActionLabel("platform.something_new")).toBe("platform.something_new");
  });
});
