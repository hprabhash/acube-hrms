// The Settings section tabs (IMP-136): Security, and for all-branch organisation settings
// managers Notifications and Email templates. Email templates live on Admin › Integrations since
// IMP-151 (Integrations.dc.html "Email templates"); the tab links there.
export const SETTINGS_TABS = [
  { id: "security", label: "Security", href: "/admin/settings" },
  // IMP-175: the company's legal details (Settings.dc.html "Company profile").
  { id: "organisation", label: "Organisation", href: "/admin/settings/organisation" },
  { id: "notifications", label: "Notifications", href: "/admin/settings/notifications" },
  // D-52 (IMP-393): the IP allow-list for sign-in, off by default.
  { id: "network", label: "Network access", href: "/admin/settings/network" },
  // IMP-186: how long each kind of record is kept; off by default (owner decision 2026-12-16 F7).
  { id: "retention", label: "Data retention", href: "/admin/settings/retention" },
  // Z-92f (D-48): the company's own Privacy and Acceptable use texts.
  { id: "legal", label: "Privacy and acceptable use", href: "/admin/settings/legal" },
  { id: "email-templates", label: "Email templates", href: "/admin/integrations/email-templates" },
];

// The Integrations page's header tabs (IMP-151; Integrations.dc.html L1176-1177).
export const INTEGRATIONS_TABS = [
  { id: "integrations", label: "Integrations", href: "/admin/integrations" },
  { id: "email-templates", label: "Email templates", href: "/admin/integrations/email-templates" },
  // IMP-172: the company's switch and sender for email over the operator's SMTP server.
  { id: "email-sending", label: "Email sending", href: "/admin/integrations/email-sending" },
];
