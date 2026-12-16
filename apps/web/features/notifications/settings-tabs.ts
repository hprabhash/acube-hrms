// The Settings section tabs (IMP-136): Security, and for all-branch organisation settings
// managers Notifications and Email templates. Email templates live on Admin › Integrations since
// IMP-151 (Integrations.dc.html "Email templates"); the tab links there.
export const SETTINGS_TABS = [
  { id: "security", label: "Security", href: "/admin/settings" },
  { id: "notifications", label: "Notifications", href: "/admin/settings/notifications" },
  { id: "email-templates", label: "Email templates", href: "/admin/integrations/email-templates" },
];

// The Integrations page's header tabs (IMP-151; Integrations.dc.html L1176-1177).
export const INTEGRATIONS_TABS = [
  { id: "integrations", label: "Integrations", href: "/admin/integrations" },
  { id: "email-templates", label: "Email templates", href: "/admin/integrations/email-templates" },
];