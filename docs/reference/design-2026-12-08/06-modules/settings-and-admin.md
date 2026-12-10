# Settings and administration

**Who:** system admin. **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/15-01_settings.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/15-02_platform-overview.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/15-03_audit-log-sessions.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/15-04_integrations-email-templates.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/15-05_system-pages-403-404-maintenance-offline-empty.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/04-01_users-roles-permissions.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/16-01_sign-in.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/16-02_forgot-reset-password-first-login-2-step.png`

## Settings (sections)

- **Header card** with a stats strip: settings (count across sections), branch overrides, last change, security checks.
- **Left section library**, grouped (Organisation · Work rules · Access & alerts) with a "Find a setting" search box; sections with unsaved edits show a dot; the active section is highlighted.
- Each section is a set of **field-group cards** (title, description, fields on a 2-column grid).
- Unsaved changes raise a **floating save bar** at the bottom (n changes · Discard · Save changes).
- Super admin: Usage & health card on Platform overview (seats, storage, API usage, error rate) with "View as" for support view.

## Users, roles & permissions
- Role list with a permission matrix by module and action (view/create/edit/approve/export).
- Users per role, with **Enable/Disable sign-in** (data kept, sessions end).
- 2FA status per user.

## Audit log
- Events with time, actor, action, module, **IP address**, before/after detail. Filters by module/actor/date. Export.
- **Signed in now:** active sessions with IP, device, since, office/remote; Sign out one person or everyone.

## Integrations
- Microsoft 365 SSO, eSSL biometric, Jira Cloud (issue keys only for timesheets), Teams, HDFC bank file, TRACES, Slack, Google Workspace.
- **Email templates** with placeholders and Send test.

> Note: the Jira integration card is in the prototype. The timesheet brief says no Jira API integration, so treat the card as **future/optional** and keep timesheet Jira entry manual.

## System pages
403 no access, 404 not found, 503 maintenance, offline, empty state.

## Sign-in
- Password or single sign-on; keep-me-signed-in switch; forgot password.
- **Sign-in help:** forgot → OTP → reset (strength meter) → done; first-login password set; 2-step verification with "trust this device".
