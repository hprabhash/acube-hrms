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

- **Company profile:** name, address, city, PIN, phone, fax, email, website, employee code prefix, default annual leave, TDS on/off, licences.
- **Logo, seal & signature:** logo, seal, signatory, and where they print (letters, TDS certificates, payslips).
- **Home dashboard:** cards HR can switch on or off.
- **Formats:** financial year, date and number formats, locale.
- **Payroll:** a pointer to Payroll settings, plus default tax regime and gratuity ceiling.
- **Attendance & geofence**
- **Security:** 2-step verification, session timeout, password policy, IP allow-list.
- **Notifications**

Settings are never duplicated: pay schedule/work week live only in Payroll settings; claim limits only in Reimbursements › Policy.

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
