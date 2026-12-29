// The Settings section tabs (IMP-136): Security, and for all-branch organisation settings
// managers Notifications and Email templates. Email templates live on Admin › Integrations since
// IMP-151 (Integrations.dc.html "Email templates"); the tab links there.
export const SETTINGS_TABS = [
  { id: "security", label: "Security", icon: "shield" as const, href: "/admin/settings" },
  // IMP-175: the company's legal details (Settings.dc.html "Company profile").
  { id: "organisation", label: "Organisation", icon: "org" as const, href: "/admin/settings/organisation" },
  { id: "notifications", label: "Notifications", icon: "bell" as const, href: "/admin/settings/notifications" },
  // D-52 (IMP-393): the IP allow-list for sign-in, off by default.
  { id: "network", label: "Network access", icon: "network" as const, href: "/admin/settings/network" },
  // IMP-186: how long each kind of record is kept; off by default (owner decision 2026-12-16 F7).
  { id: "retention", label: "Data retention", icon: "archive" as const, href: "/admin/settings/retention" },
  // Z-92f (D-48): the company's own Privacy and Acceptable use texts.
  { id: "legal", label: "Privacy and acceptable use", icon: "scale" as const, href: "/admin/settings/legal" },
  { id: "email-templates", label: "Email templates", icon: "mail" as const, href: "/admin/integrations/email-templates" },
];

// The Settings section library (UX-B-035; Settings.dc.html L1088-1167, L2161: "Sections", grouped
// Organisation / Work rules / Access & alerts, searched with "Find a setting"). Each section is an
// existing page; `find` holds the words of the settings on it, so the search reaches them.
export type SettingsGroup = "Organisation" | "Work rules" | "Access & alerts";
export const SETTINGS_GROUPS: { label: SettingsGroup; icon: "org" | "sliders" | "lock" }[] = [
  { label: "Organisation", icon: "org" },
  { label: "Work rules", icon: "sliders" },
  { label: "Access & alerts", icon: "lock" },
];
const SECTION_NOTES: Record<string, { group: SettingsGroup; description: string; find: string }> = {
  organisation: { group: "Organisation", description: "Legal details and employee IDs", find: "company legal name registered address PAN TAN GSTIN CIN employee ID prefix" },
  retention: { group: "Organisation", description: "How long each kind of record is kept", find: "data retention keep delete records" },
  legal: { group: "Organisation", description: "The company's own texts", find: "privacy notice acceptable use policy" },
  security: { group: "Access & alerts", description: "Passwords, sign-in lockout and sessions", find: "password length lockout failed attempts two-step verification codes idle limit session keep me signed in trusted devices" },
  network: { group: "Access & alerts", description: "Where people may sign in from", find: "IP allow-list address range sign-in" },
  notifications: { group: "Access & alerts", description: "Company email switches by category", find: "email notifications categories outgoing email" },
  "email-templates": { group: "Access & alerts", description: "On Integrations", find: "email templates subject body" },
};
export const SETTINGS_SECTIONS = [
  ...SETTINGS_TABS.map((t) => ({ ...t, ...SECTION_NOTES[t.id]! })),
  // The company's work rules (attendance, leave, payroll and the rest) are the policy settings, on their own page.
  { id: "policy", label: "Policy settings", icon: "sliders" as const, href: "/admin/policy-settings", group: "Work rules" as const, description: "Company rules, their versions and locks", find: "attendance leave payroll exits onboarding projects policy rules versions lock" },
];

// The Integrations page's header tabs (IMP-151; Integrations.dc.html L1176-1177).
export const INTEGRATIONS_TABS = [
  { id: "integrations", label: "Integrations", icon: "plug" as const, href: "/admin/integrations" },
  { id: "email-templates", label: "Email templates", icon: "mail" as const, href: "/admin/integrations/email-templates" },
  // IMP-172: the company's switch and sender for email over the operator's SMTP server.
  { id: "email-sending", label: "Email sending", icon: "send" as const, href: "/admin/integrations/email-sending" },
];
