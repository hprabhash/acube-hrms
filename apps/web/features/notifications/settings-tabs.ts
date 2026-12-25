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

// The Integrations page's header tabs (IMP-151; Integrations.dc.html L1176-1177).
export const INTEGRATIONS_TABS = [
  { id: "integrations", label: "Integrations", icon: "plug" as const, href: "/admin/integrations" },
  { id: "email-templates", label: "Email templates", icon: "mail" as const, href: "/admin/integrations/email-templates" },
  // IMP-172: the company's switch and sender for email over the operator's SMTP server.
  { id: "email-sending", label: "Email sending", icon: "send" as const, href: "/admin/integrations/email-sending" },
];
