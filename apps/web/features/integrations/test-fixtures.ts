// Fictional integration catalogues for the component tests and the mock API (IMP-151).
const notAvailable = [
  { key: "microsoft_sign_in", name: "Microsoft 365 sign-in", category: "sign_in", reason: "deferred", source: "AUTH-015" },
  { key: "microsoft_teams", name: "Microsoft Teams", category: "notifications", reason: "not_in_first_release", source: "Owner decision 2026-12-16 (item 20)" },
  { key: "slack", name: "Slack", category: "notifications", reason: "not_in_first_release", source: "Owner decision 2026-12-16 (item 20)" },
  { key: "essl_biometric", name: "eSSL biometric devices", category: "attendance", reason: "not_in_first_release", source: "Owner decision 2026-12-16 (item 20)" },
  { key: "hdfc_salary_file", name: "HDFC salary file", category: "payroll", reason: "not_in_first_release", source: "Owner decision 2026-12-16 (item 20)" },
  { key: "traces", name: "TRACES", category: "compliance", reason: "blocked", source: "BR-INT-001" },
  { key: "jira_cloud", name: "Jira Cloud", category: "work", reason: "not_planned", source: "TIME-002" },
].map((x) => ({ ...x, status: "not_available" }));

export type CatalogueOptions = {
  google?: "on" | "off" | "not_configured";
  linkedUsers?: number;
  /** D-36b: the company's Google domains; with none, Google is unavailable. */
  domains?: string[];
  email?: "console" | "none";
  canOpenRuns?: boolean;
};

export function catalogue(o: CatalogueOptions = {}) {
  const google = o.google ?? "on";
  const domains = o.domains ?? ["acube.example"];
  const noDomains = google === "on" && domains.length === 0;
  const email = o.email ?? "console";
  return {
    data: [
      {
        key: "google_sign_in",
        name: "Google sign-in",
        category: "sign_in",
        status: google === "on" && !noDomains ? "available" : "not_configured",
        reason: noDomains ? "no_domains" : google === "on" ? "in_use" : google === "off" ? "company_off" : "operator_setup",
        source: "AUTH-002",
        google: { configured: google !== "not_configured", allowed: google !== "off", linkedUsers: o.linkedUsers ?? 2, domains },
      },
      {
        key: "email_delivery",
        name: "Email delivery",
        category: "notifications",
        status: email === "console" ? "available" : "not_configured",
        reason: email === "console" ? "console_demo" : "operator_setup",
        source: "KL-28",
        email: {
          delivery: email,
          days: 7,
          deliveries: { queued: 3, accepted: 12, delivered: 0, bounced: 0, failed: 1, suppressed: 7, suppressedBy: { companySwitch: 0, templateSwitch: 1, preference: 3, notConfigured: 0, sendingOff: 0, userDisabled: 2, companySuspended: 1 } },
        },
      },
      {
        key: "bank_advice",
        name: "Bank advice file",
        category: "payroll",
        status: "available",
        reason: "generic_export",
        source: "PAY-011",
        bankAdvice: { format: "generic", canOpenRuns: o.canOpenRuns ?? true },
      },
      ...notAvailable,
    ],
  };
}
