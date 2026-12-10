# Exported screens

> **Candidate r1 (2026-12-08).** This copy lists the imported 2026-12-08 screens plus the candidate's corrected and new screens. Screens marked *superseded* or *deferred* keep their PNGs in `docs/reference/design-2026-12-08/03-screenshots/` as an archive; candidate PNGs (suffix `-c1`) are in this folder's `03-screenshots/`. Candidate PNGs are full-colour.

Every PNG below exists in `03-screenshots/<size>/<theme>/`. Sizes: desktop 1440px, tablet 768px, mobile 390px wide. Captures are full page height. Light and dark exist for every listed size.

PNGs are optimised to a 256-colour palette (visually lossless for this flat UI). The sign-in screens (16-*) are kept as full-colour PNG because of the photo background.

| ID | Module | Screen | Desktop | Tablet | Mobile | Visible to | Notes |
|---|---|---|---|---|---|---|---|
| 01-01 | Employee portal | Employee dashboard (post-login home) | ✓ | ✓ | ✓ | All roles | Default landing page after sign-in for every user. |
| 01-02 | Employee portal | My profile · Overview | ✓ | ✓ | ✓ | All roles (own); HR/admin (others) | Profile card with 9 tabs; see employee-portal.md. |
| 01-03 | Employee portal | My profile · Bank & IDs | ✓ | ✓ | ✓ | All roles | Masked IDs with reveal; passport and visas. |
| 01-04 | Employee portal | Employee handbook | ✓ | ✓ | ✓ | All roles | Read-only policy chapters. |
| 01-05 | Employee portal | Notifications | ✓ | ✓ | ✓ | All roles | Revised in candidate: `01-05_notifications-c1`. |
| 01-06 | Employee portal | Holidays (employee view) | ✓ | ✓ | ✓ | All roles | Read-only published calendar. |
| 01-07 | Employee portal | Help desk · my tickets | ✓ | ✓ | ✓ | All roles |  |
| 01-08 | Employee portal | Learning platforms | ✓ | ✓ | ✓ | All roles | Shared logins masked with logged reveal. |
| 01-09 | Employee portal | Appraisal · self-assessment | ✓ | ✓ | ✓ | All roles |  |
| 02-01 | Organisation | Organisation · org chart | ✓ | ✓ | ✓ | HR, Super admin | Pan/zoom org chart. |
| 02-02 | Organisation | Organisation · branches | ✓ | ✓ | ✓ | HR, Super admin |  |
| 02-03 | Organisation | Organisation · lists & help-desk routing | ✓ | ✓ | ✓ | HR, Super admin | Master lists (statuses, banks, visa types…). |
| 02-04 | Organisation | Companies (multi-company) | ✓ | ✓ | ✓ | Platform admin | Corrected in spec: no plan, seats, billing or "View as" (X-23, X-24). |
| 02-05 | Organisation | Companies · billing | ✓ | — | — | Super admin | **Deferred, unapproved (X-24).** Archive only; do not build. |
| 02-06 | Organisation | Companies · branding | ✓ | — | — | Super admin | **Deferred, unapproved (X-25).** Archive only; do not build. |
| 03-01 | HR | HR dashboard | ✓ | ✓ | ✓ | HR |  |
| 03-02 | HR | Employee directory (table) | ✓ | ✓ | ✓ | HR, Super admin | Toolbar: search → filter → sort → group; table/card toggle; preview sheet. |
| 03-03 | HR | Employee directory · preview sheet | ✓ | — | — | HR, Super admin | Compact sheet with previous/next employee. |
| 03-04 | HR | Onboarding pipeline | ✓ | ✓ | ✓ | HR |  |
| 03-05 | HR | Exits & full-and-final settlement | ✓ | ✓ | ✓ | HR, Payroll |  |
| 03-06 | HR | Appraisal cycle (HR) | ✓ | ✓ | ✓ | HR |  |
| 03-07 | HR | Announcements | ✓ | ✓ | ✓ | HR |  |
| 03-08 | HR | Holiday calendar (HR editor) | ✓ | ✓ | ✓ | HR | Draft/publish per year. |
| 04-01 | Roles & permissions | Users, roles & permissions | ✓ | ✓ | ✓ | Org admin | **Superseded** by `04-01_users-roles-permissions-c1` (use, may assign, sensitive). |
| 05-01 | Approvals | Approvals inbox | ✓ | ✓ | ✓ | Managers, HR | Leave, WFH, timesheets, corrections. |
| 05-02 | Approvals | Team appraisals | ✓ | ✓ | ✓ | Managers |  |
| 05-03 | Approvals | Team reimbursement claims | ✓ | ✓ | ✓ | Managers |  |
| 05-04 | Approvals | IT approvals | ✓ | ✓ | ✓ | IT admin | **Not approved (X-27).** Archive only; access requests never grant ACUBE roles. |
| 06-01 | Attendance | Attendance & check-in | ✓ | ✓ | ✓ | All roles |  |
| 06-02 | Attendance | Attendance corrections | ✓ | ✓ | ✓ | HR |  |
| 06-03 | Attendance | Leave policy | ✓ | ✓ | ✓ | HR |  |
| 07-01 | Leave | Leave & WFH | ✓ | ✓ | ✓ | All roles |  |
| 08-01 | Payroll | Payroll run · November 2026 | ✓ | ✓ | ✓ | Payroll |  |
| 08-02 | Payroll | Salary structures · templates | ✓ | ✓ | ✓ | Payroll, HR |  |
| 08-03 | Payroll | Salary structures · employees | ✓ | ✓ | ✓ | Payroll, HR |  |
| 08-04 | Payroll | Salary structures · adjust one employee | ✓ | — | — | Payroll | Per-employee overrides on top of the template. |
| 08-05 | Payroll | Payroll settings · statutory (EPF) | ✓ | ✓ | ✓ | Payroll |  |
| 08-06 | Payroll | Payroll settings · pay schedule | ✓ | ✓ | ✓ | Payroll |  |
| 08-07 | Payroll | Payroll settings · salary components | ✓ | ✓ | ✓ | Payroll |  |
| 08-08 | Payroll | Payroll settings · payslip & letter templates | ✓ | ✓ | ✓ | Payroll |  |
| 08-09 | Payroll | Payroll reports · salary register | ✓ | ✓ | ✓ | Payroll |  |
| 08-10 | Payroll | Statutory filings | ✓ | ✓ | ✓ | Payroll |  |
| 08-11 | Payroll | My payroll · overview | ✓ | ✓ | ✓ | All roles | Employee payroll hub (9 tabs). |
| 08-14 | Payroll | My payroll · year to date | ✓ | ✓ | ✓ | All roles | Stats, net pay by month, YTD table. Payroll blocked; route `/me/payroll?tab=ytd` (X-28 resolved). |
| 08-12 | Payroll | Reimbursements (employee) | ✓ | ✓ | ✓ | All roles |  |
| 08-13 | Payroll | Reimbursements (payroll verification) | ✓ | ✓ | ✓ | Payroll |  |
| 08-15 | Payroll | Payroll reports · cost by department | ✓ | ✓ | ✓ | Payroll |  |
| 09-01 | Tax declarations | Tax declaration (Form 124) | ✓ | ✓ | ✓ | All roles |  |
| 09-02 | Tax declarations | Tax declarations (payroll) | ✓ | ✓ | ✓ | Payroll |  |
| 09-03 | Tax declarations | Investment proof verification | ✓ | ✓ | ✓ | Payroll |  |
| 09-04 | Tax declarations | Investment proofs (employee upload) | ✓ | ✓ | ✓ | All roles | One card per declared item; upload and submit. Payroll blocked; route `/me/payroll?tab=proofs` (X-28 resolved). |
| 10-01 | Loans | Loans, advances & gratuity | ✓ | ✓ | ✓ | All roles |  |
| 11-01 | Assets | My assets & requests | ✓ | ✓ | ✓ | All roles | Replace/repair requests. |
| 11-02 | Assets | IT assets & custody | ✓ | ✓ | ✓ | IT admin |  |
| 11-03 | Assets | Asset inventory | ✓ | ✓ | ✓ | IT admin |  |
| 11-04 | Assets | Help desk · IT queue | ✓ | ✓ | ✓ | IT admin |  |
| 11-05 | Assets | Asset requests (IT admin) | ✓ | ✓ | ✓ | IT admin | Stage flow illustrative; no approval chain approved (X-27). |
| 12-01 | Clients & projects | Clients & projects (master data) | ✓ | ✓ | ✓ | Admin, PM |  |
| 12-02 | Clients & projects | Employee project assignments | ✓ | ✓ | ✓ | Admin, PM |  |
| 12-03 | Clients & projects | My projects | ✓ | ✓ | ✓ | All roles |  |
| 12-04 | Clients & projects | Project manager dashboard | ✓ | ✓ | ✓ | Project managers |  |
| 12-05 | Clients & projects | Resource planner (allocation) | ✓ | ✓ | ✓ | Project managers |  |
| 13-01 | Timesheets | Timesheet entry (week) | ✓ | ✓ | ✓ | All roles |  |
| 13-02 | Timesheets | Timesheet · mobile layout | — | — | ✓ | All roles | Designed mobile layout (authoritative for mobile). |
| 14-01 | Reports | Reports & insights | ✓ | ✓ | ✓ | HR, managers |  |
| 14-02 | Reports | Payroll reports · gratuity liability | ✓ | ✓ | ✓ | Payroll |  |
| 15-01 | Settings & admin | Settings | ✓ | ✓ | ✓ | Super admin | Security section completed in candidate: `15-01_settings-security-c1` (approved settings only). Other sections have no approved rules. |
| 15-02 | Settings & admin | Platform overview | ✓ | ✓ | ✓ | Platform admin | "View as" removed (X-23); aggregates need a contract operation. |
| 15-03 | Settings & admin | Audit log & sessions | ✓ | ✓ | ✓ | Org admin | Revised in candidate: `15-03_audit-log-c1`. |
| 15-04 | Settings & admin | Integrations & email templates | ✓ | ✓ | ✓ | Super admin |  |
| 15-05 | Settings & admin | System pages (403/404/maintenance/offline/empty) | ✓ | ✓ | ✓ | All roles |  |
| 16-01 | Sign-in | Sign in | ✓ | ✓ | ✓ | Public |  |
| 16-02 | Sign-in | Forgot / reset password, first login, 2-step | ✓ | ✓ | ✓ | Public | Reset part **superseded** by `16-04_password-reset-link-c1` (X-33). |
| 16-03 | Sign-in | Account activation (new joiner) | ✓ | ✓ | ✓ | Public (invited joiner) | **Superseded** by `16-03_accept-invitation-c1` (X-26). |
| 00-01 | Design system | Design system reference board | ✓ | — | — | — | Tokens and components (light + dark). |

## Candidate r1 screens

| ID | Module | Screen | Desktop | Tablet | Mobile | Visible to | Status |
|---|---|---|---|---|---|---|---|
| 01-05-c1 | Employee portal | Notifications (security alerts, states) | ✓ | ✓ | ✓ | All roles | Revised; security types pending approval |
| 01-10-c1 | Employee portal | Recovery clearance | ✓ | ✓ | ✓ | Recovered user | New; contract operations missing |
| 01-11-c1 | Employee portal | My profile · Security (sessions, devices, 2-step) | ✓ | ✓ | ✓ | All roles (own) | New; contract exists |
| 02-07-c1 | Organisation | Companies · second-admin and suspension requests | ✓ | ✓ | ✓ | Platform admin | New; Stage D pending |
| 02-08-c1 | Organisation | Company sheet · security (suspend, reactivate, re-issue) | ✓ | ✓ | ✓ | Platform admin | New; partly in contract |
| 04-01-c1 | Roles & permissions | Roles and permissions (use, may assign, sensitive) | ✓ | ✓ | ✓ | Org admin | Corrected |
| 04-02-c1 | Roles & permissions | Person: effective permissions and grants | ✓ | ✓ | ✓ | Org admin | New |
| 04-03-c1 | Roles & permissions | Grant a role: delegation states | ✓ | ✓ | ✓ | Org admin | New; Stage D pending |
| 04-04-c1 | Roles & permissions | Security requests | ✓ | ✓ | ✓ | Org admin | New; Stage D pending |
| 04-05-c1 | Roles & permissions | Account recovery and restricted actors | ✓ | ✓ | ✓ | Org admin | New; Stage D pending |
| 04-06-c1 | Roles & permissions | Second administrator request | ✓ | ✓ | ✓ | Single org admin | New; Stage D pending |
| 04-07-c1 | Roles & permissions | Company suspension request | ✓ | ✓ | ✓ | Org admin | New; Stage D pending |
| 15-03-c1 | Settings & admin | Audit log | ✓ | ✓ | ✓ | Org admin | Revised; Stage D names pending |
| 15-06-c1 | Settings & admin | Platform audit log | ✓ | ✓ | ✓ | Platform admin | New; contract exists |
| 16-03-c1 | Sign-in | Accept invitation | ✓ | ✓ | ✓ | Public (invited) | Corrected (X-26) |
| 16-04-c1 | Sign-in | Password reset by emailed link | ✓ | ✓ | ✓ | Public | Corrected (X-33) |
| 04-08-c1 | Roles & permissions | Edit role permissions (existing roles only) | ✓ | ✓ | ✓ | Org admin | New (final refinement); contract operation and code missing |
| 04-09-c1 | Roles & permissions | Invitations: send, re-send, pending, acceptance | ✓ | ✓ | ✓ | Org admin, HR | New (final refinement); revoke operation missing |
| 15-01-c1 | Settings & admin | Settings · security (BR-SEC-001) | ✓ | ✓ | ✓ | Org admin | New (final refinement); contract exists |
| 16-05-c1 | Sign-in | Platform administrator sign-in and two-step | ✓ | ✓ | ✓ | Platform admin | New (final refinement); enrolment-code parameter missing |
| 16-06-c1 | Platform | Platform session and platform-only navigation | ✓ | ✓ | ✓ | Platform admin | New (final refinement) |

**Candidate r1: 21 screens · 126 PNG files** (3 sizes × 2 themes). Imported: **75 screens · 426 PNG files.** — means not exported at that size on purpose (the design-system board is desktop-only; the timesheet mobile layout is mobile-only).