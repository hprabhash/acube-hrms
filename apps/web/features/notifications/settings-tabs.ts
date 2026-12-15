// The Settings section tabs (IMP-136): Security, and for all-branch organisation settings
// managers Notifications and Email templates. There is no Integrations page yet, so the email
// templates the design places there (Integrations.dc.html "Email templates") sit here.
export const SETTINGS_TABS = [
  { id: "security", label: "Security", href: "/admin/settings" },
  { id: "notifications", label: "Notifications", href: "/admin/settings/notifications" },
  { id: "email-templates", label: "Email templates", href: "/admin/settings/email-templates" },
];
