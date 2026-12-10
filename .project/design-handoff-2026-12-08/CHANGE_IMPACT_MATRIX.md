# Screen and workflow change-impact matrix: design handoff 2026-12-08

- **Date:** 2026-12-08.
- **Source:** `docs/reference/design-2026-12-08/CHANGELOG.md`, checked against a file comparison with `docs/reference/design/` ([comparison report](COMPARISON_REPORT.md)).
- **Status labels:** *Ready* = no open conflict and the module is not blocked; *Blocked (rules)* = the module waits for business rules; *Conflict* = see [conflicts and gaps](CONFLICTS_AND_GAPS.md); *Contract gap* = no operation in `openapi/openapi.yaml` yet.

**Every screen** gains the app-wide patterns: page header card (§27), stats strip (§28), boxed table (§29), panel (§30), rich table cells (§31) and the new sidebar item states (§22). These change the layout only, not behaviour or permissions. The layout work is covered by X-29 and X-30.

## New screens

| ID | Screen | Visible to (handoff) | Change | Impact | Status |
| --- | --- | --- | --- | --- | --- |
| 02-05 | Companies · billing | Super admin | New tab | Platform scope; no rule, contract or provider | Conflict X-24 |
| 02-06 | Companies · branding | Super admin | New tab | Sign-in branding needs tenant discovery before sign-in | Conflict X-25 |
| 05-04 | IT approvals | IT admin | New page; IT admin › Approvals points here | New approval chains | Conflict X-27; Blocked (rules) |
| 08-14 | My payroll · year to date | All roles | New tab | Payroll | Blocked (rules); route `/me/payroll?tab=ytd` (X-28 resolved) |
| 08-15 | Payroll reports · cost by department | Payroll | New tab | Payroll | Blocked (rules) |
| 09-04 | Investment proofs (employee upload) | All roles | New tab | Tax and payroll; uses the upload drop zone (§34) | Blocked (rules); route `/me/payroll?tab=proofs` (X-28 resolved) |
| 11-05 | Asset requests (IT admin) | IT admin | New page | Asset module | Blocked (rules); X-27 |
| 16-03 | Account activation (new joiner) | Public (invited) | Now captured | Identity, invitation acceptance, sensitive data before activation | Conflict X-26; depends on Stage D and Prompt 07 |

## Renamed screens

| ID | Was | Now | Impact |
| --- | --- | --- | --- |
| 01-02 | My profile · At a glance (`01-02_my-profile-at-a-glance.png`) | My profile · Overview (`01-02_my-profile-overview.png`) | Title and file name. No repository document links to the old file names |
| 01-03 | My profile · Bank, IDs & travel (`01-03_my-profile-bank-ids-travel.png`) | My profile · Bank & IDs (`01-03_my-profile-bank-ids.png`) | Title and file name. Passport and visas are still listed (`SCREENS.md`). Masked values stay a server-side reveal (PRD HR-009) |

## Redesigned screens (existing IDs)

| Area | Screens | Behavioural change found in the spec diff | Status |
| --- | --- | --- | --- |
| Employee portal | 01-02, 01-03, 01-07, 01-08 | Profile tabs inside the profile card; help-desk common requests grid; learning cards hide sign-in details | 01-03 bank and ID data: sensitive permissions and BR-DATA-002 unchanged |
| Organisation | 02-04 | Companies table gains plan, seats and billing state; Overview · Billing · Branding · Settings tabs; "View as" | Conflict X-23, X-24, X-25 |
| HR | 03-04, 03-05, 03-06 | Onboarding HR view (stats, joining calendar, attention list, pipeline); exits header card; appraisal stepper | HR rules unapproved |
| Approvals | 05-01, 05-02, 05-03 | Tabs Timesheets · Leave · Work from home; IT admin removed from 05-01 | Contract `listApprovalInbox` and `decideApprovalStep` exist; leave and timesheet rules unapproved |
| Attendance and leave | 06-01, 06-02, 06-03, 07-01 | Header cards; balances in the header; requests table without scroll | Blocked (rules); X-32 |
| Payroll | 08-01 to 08-13 | Run split into header, steps, stats and a review check grid; settings in cards | Blocked (rules) |
| Tax | 09-01, 09-02, 09-03 | Section navigator (§32); proofs redesign | Blocked (rules) |
| Loans | 10-01 | Borrowing options, loan planner, history, policy, gratuity projection | Blocked (rules); X-32 |
| Assets | 11-01 to 11-04 | My assets list and shortcuts; IT pages with header cards | Blocked (rules) |
| Projects and timesheets | 12-03, 12-04, 12-05, 13-01 | Header cards with stats; timesheet status strip | 12-04 and 12-05 post-MVP (X-22); timesheet rules unapproved |
| Reports | 14-01, 14-02 | Header card; full width | Report rules unapproved; 14-02 payroll |
| Settings and admin | 15-01, 15-02 | Settings: section library, field-group cards, floating save bar, section list removed from the spec; platform usage and health card with "View as" | 15-01 gap (section placement of BR-SEC-001 settings); 15-02 X-23 |

## Unchanged

Sign-in (16-01, 16-02), system pages (15-05), the design-system board (00-01), the timesheet mobile layout (13-02), 04-01 Users, roles and permissions (spec unchanged; screenshot re-exported), 15-03 Audit log and sessions (spec unchanged), 15-04 Integrations, notifications (01-05; spec unchanged), tokens, colours, typography, spacing, breakpoints and brand assets.

## Workflows touched by Prompt 06 or Stage D

| Workflow | Handoff change | Impact on Stage D and Prompt 07 |
| --- | --- | --- |
| Role delegation, branch scope, approvals, recovery, restrictions, clearance, second admin, suspension requests | None: not designed | Screens missing ([conflicts and gaps](CONFLICTS_AND_GAPS.md) section 4) |
| Invitation acceptance | 16-03 now captured | Conflicts with v16 acceptance (X-26) |
| Company suspension | Companies table status and billing states | Billing states are not suspension (X-24); suspension stays `platform_suspend_tenant` (v16) |
| Audit | 15-03 unchanged | Stage D audit names pending; tenant audit is not platform data (X-14, X-23) |
| Notifications | None | Stage D notification types pending approval |
