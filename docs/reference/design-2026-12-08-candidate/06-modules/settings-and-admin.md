# Settings and administration

**Who:** system admin. **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/15-01_settings.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/15-02_platform-overview.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/15-03_audit-log-sessions.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/15-04_integrations-email-templates.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/15-05_system-pages-403-404-maintenance-offline-empty.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/04-01_users-roles-permissions.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/16-01_sign-in.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/16-02_forgot-reset-password-first-login-2-step.png` — the reset part is superseded by `16-04_password-reset-link-c1.png` (candidate r1, X-33); the first-login and 2-step parts stand

## Settings (sections)

- **Header card** with a stats strip: settings (count across sections), branch overrides, last change, security checks.
- **Left section library**, grouped (Organisation · Work rules · Access & alerts) with a "Find a setting" search box; sections with unsaved edits show a dot; the active section is highlighted.
- Each section is a set of **field-group cards** (title, description, fields on a 2-column grid).
- Unsaved changes raise a **floating save bar** at the bottom (n changes · Discard · Save changes).
- Platform admin: Usage & health card on Platform overview (aggregates only, never a company's data). *"View as" support view removed (candidate r1, X-23).* Needs a contract operation.

## Users, roles & permissions

> **Candidate r1 (Section 5 of the brief):** replaced by `security-and-access.md` and screens 04-01 to 04-07 (`*-c1.png`). The module-by-action matrix cannot express design v16, so it is retired in the candidate.

- Tabs: **Roles & permissions · People · Security requests · Signed in now**.
- Roles show each permission code with separate **Use** and **May assign** columns and a **Sensitive** tag (04-01).
- A person shows **effective permissions** (code, right, branch scope, source role), every **grant** with its state (active, pending second approval, rejected, revoked), recovery protection and disabled reasons (04-02).
- Actions appear from the server's answer about what the viewer may do, never from a role name.
- **Enable/Disable sign-in** (data kept, sessions end), sign out everywhere, 2FA status per user.

## Audit log
- Events with time, actor, action, module, **IP address**, before/after detail. Filters by module/actor/date. Export.
- *Candidate r1:* unauthenticated events show no user and no IP address until trusted-proxy handling exists (Prompt 07). Details never contain tokens, passwords, codes or hashes. Security event names that are not yet approved show a "name pending" tag (15-03-c1). Platform audit is a separate page (15-06-c1).
- **Signed in now:** active sessions with IP, device, since, office/remote; Sign out one person or everyone.
- *Candidate r1:* listing another person's sessions has no contract operation or permission code yet (owner to confirm). "Sign out everyone" must respect the delegation rules (D-3, dominance).

## Integrations
- Microsoft 365 SSO, eSSL biometric, Jira Cloud (issue keys only for timesheets), Teams, HDFC bank file, TRACES, Slack, Google Workspace.
- **Email templates** with placeholders and Send test.

> Note: the Jira integration card is in the prototype. The timesheet brief says no Jira API integration, so treat the card as **future/optional** and keep timesheet Jira entry manual.

## System pages
403 no access, 404 not found, 503 maintenance, offline, empty state.

## Sign-in
- Password or Google; keep-me-signed-in switch (non-privileged roles only); forgot password. The Microsoft 365 button stays hidden (X-12, AUTH-015). The sign-in page is the same for every company (X-25).
- **Password reset (candidate r1, X-33):** forgot → generic "check your email" → single-use emailed link → new password → done (16-04-c1). No one-time code. The response never says whether an account exists. *Discrepancy recorded:* the PRD and the 2026-12-08 prototype describe a code; the contract and design v16 use an emailed token. The contract is unchanged.
- First-login password set; 2-step verification with "trust this device" (non-privileged roles only).
- **Invitation acceptance (candidate r1, X-26):** replaces the six-step 16-03 activation. A single-use emailed link → password or Google → done, in one step (16-03-c1). Privileged roles then enrol two-step verification and save recovery codes. No 6-digit code, and no Aadhaar, bank or document collection before activation (BR-DATA-002 is undecided). Invitation expiry shows the server's date; the ordinary invitation lifetime is undecided.
