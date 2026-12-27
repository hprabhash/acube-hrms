# Design export of 2026-12-12: inventory and route map

**Sources:** the owner supplied two archives on 2026-12-12. Neither was modified.

| Archive | SHA-256 (first 16) | What it is | Where it is in the repository |
| --- | --- | --- | --- |
| `ACUBE-DESIGN-HANDOFF_2026-12-08.zip` | `DD5B999770480310` | The 2026-12-08 handoff: brand, design system, 426 screenshots, components, interactions, module specs, developer handoff, prototype source | Already at `docs/reference/design-2026-12-08/`, all 525 files identical byte for byte (checked 2026-12-12). Nothing extracted again |
| `ACUBE HRMS-project.zip` | `A5F03BACE414B009` | A newer export of the whole design project: 49 static HTML pages (`*.dc.html`) running React from `_runtime/`, a canvas file and 2 images | Extracted unchanged to `docs/reference/design-2026-12-12-project/` |

**What the project export is.** It is not a Next.js or npm project. Each page is one self-contained HTML file: a design-system stylesheet, page styles, and a template the bundled runtime renders. Its README says to serve the folder and open a page; it was run that way (`python -m http.server`) and screenshotted with Playwright at 1440×900, 820×1180 and 390×844.

**How it differs from the 2026-12-08 handoff's prototype source (`08-prototype-source/`):**
- All 49 shared pages differ, mostly only in runtime script paths and image URLs (`/_blob/…` became `./assets/…`).
- Five pages carry real changes. `Employees`, `Clients`, `Organisation` and `Roles` each lost about 6 KB of profile styles. `Login`, `ResetPassword` and `Activate` carry the "v2" signed-out frame.
- New in the export: `Activate.dc.html` and `ITApprovals.dc.html`.
- Missing from the export: `TimesheetMobile.dc.html`.

**Design tokens.** The export's 64 colour, shadow and art variables match `apps/web/app/tokens.css`, which already defines all of them as `--ac-*`. There is one deliberate exception: inputs keep the approved candidate's `--ac-input` (aliased to `--ac-muted`), which gives 3:1 contrast. The export reverts it to `#D5D5D6`.

**Order of precedence (IMP-074).** The export is the reference for composition and look. Where it conflicts with an approved decision, the decision wins and the conflict is recorded:
- tenant identity before sign-in (X-25);
- single sign-on (X-12, AUTH-015);
- contrast;
- a business rule.

**Conflicts recorded in the UX refinement (2026-12-25; tracker `docs/quality/UX_REFINEMENT_TRACKER.md`):**
- Mobile navigation (UX-A-017): the export stacks the sidebar at 900px or less (Main.dc.html L204), an undesigned prototype reflow. The approved handoff puts navigation in a left Sheet below 900px (`design-2026-12-08/07-developer-handoff/responsive-behavior.md` L9, L18) and keeps the candidate's keyboard order (accessibility.md §2). The handoff wins.
- Toast placement (D-68): the candidate says bottom right; the export draws top centre at 440px (Timesheet.dc.html L1239). Placement is look, so the export wins.
- Touch targets: below 900px the 32px buttons and 28px icon buttons get a 44px hit area (candidate accessibility.md), invisible, so the look is the export's.
- Faint text: zero-hour dashes and similar use `--ac-muted`, not the export's faint colour, which fails contrast (candidate contrast rules).
- Button radius: the export's 4px wins over the candidate's 8px (look).
- Logo sub-label: kept at the export's 9.5px inside the `aria-hidden` logo; the candidate's 12px minimum (X-29) applies to readable text.
- Help icon: the export draws an info glyph, so Info stays (the audit row misread it as CircleHelp).
- Timesheet week target: the export's donut "x% of 40 h" and "Left to log" need a weekly target the API does not have; left out rather than invented.
- Profile hero (UX-B-016): on the light band the glass buttons use the ink token at 45%, not the export's white at 12%, so their white text keeps 4.5:1 (candidate contrast rules). The "Online" dot and the "Verified by HR" mark are drawn since owner decisions D-80 (2) and (3) (2026-12-27; migration 00271). The band's warm glow needs a colour no token has (tokens.css is the approved candidate's, pinned by the tokens test), so it is left out.
- Toasts for assistive technology (D-68; review of 2026-12-25): a toast keeps one live region through its phases, filled after it is on the page, and is reached with Alt+T over an open dialog; the export draws none of this, and accessibility wins.
- Form drawer: its problem sits beside its buttons and a click outside does not close it (Cancel, Close and Escape do); the export closes a drawer on the scrim. A long form is not thrown away by a stray click (usability and accessibility win).

## Route map

Status:
- **Frame v2:** ported from the export on 2026-12-12.
- **Built:** the screen exists, but on the earlier candidate frame; a fidelity pass against the export is owed.
- **Partly:** some of the screen exists.
- **Not built:** nothing yet.

| Export page | App route(s) | Status | Notes |
| --- | --- | --- | --- |
| Login | `/sign-in` | Frame v2 | Holidays, branch chip and SSO tab left out (IMP-074) |
| ResetPassword | `/forgot-password`, `/reset-password` | Frame v2 | Step chips left out: the flow has no verify step |
| Activate | `/activate`, `/invitation` | Partly | Frame v2. The five-step wizard (verify, details, bank and IDs, documents) is not built; `/activate` explains the invitation link (KL-100) |
| Main (shell) | every in-app page | Frame v2 | Top bar, search palette, account menu on the avatar, sidebar art and footer (IMP-075) |
| Main | `/` | Built | Dashboard (IMP-071, KL-97); body fidelity pass next |
| HRDashboard | `/hr` | Built | People overview (IMP-072, KL-98) |
| PMDashboard | `/pm` | Built | Project manager dashboard (IMP-132; corrected by the 2026-12-23 sweep) |
| Employees | `/hr/employees`, `/hr/employees/[id]` | Built | |
| Profile | `/me/profile`, `/me/profile/bank`, `/me/profile/security` | Built | |
| Organisation | `/organisation/structure` | Built | |
| Holidays | `/holidays`, `/organisation/holidays` | Built | |
| Attendance | `/attendance` | Built | |
| AttendanceAdmin | `/hr/attendance` | Built | |
| Leave | `/leave`, `/hr/leave`, `/team/leave` | Built | Team leave has the design's "Who's away this week" strip (IMP-221) above the away-today, coming-up and work-from-home lists. Weekdays are Monday to Friday as drawn, not the company's weekly offs. The design places the strip beside the employee's own leave; here it is on Team leave, where the manager's reports are known (KL-99) |
| Approvals | `/team/approvals` | Built | |
| Timesheet | `/timesheets`, `/hr/timesheets` | Built | |
| MyProjects | `/me/projects` | Built | |
| Clients, Resources | `/projects`, `/projects/[id]` | Partly | Clients live inside projects; no client directory page |
| AssetInventory, Assets | `/assets`, `/assets/[id]`, `/assets/requests` | Built | KL-95 |
| MyAssets | `/me/assets` | Built | |
| ITApprovals | `/assets/requests` | Partly | Asset requests only |
| Notifications | `/notifications` | Built | |
| Audit | `/audit` | Built | |
| Reports | `/reports` | Built | KL-96 |
| Roles | `/admin/users` | Partly | Role editor built (IMP-218) as a table of every permission code with Use and May assign, not the design's module by action grid: permissions are codes, not module and action pairs. The standard roles stay editable; the design locks "System" roles, but the standard roles are the only ones (ADR-008), so that would conflict with RBAC-003 (recorded in IMP-218). No "New custom role" (ADR-008). "Signed in now" built (IMP-216) without the network column ("Office network": no network data is kept) and without "Sign everyone out" (no operation; KL-75). Each row's "Sign out" ends every session of the person, as the API does; its name reads "Sign out <name> everywhere" (IMP-074: accessibility wins) |
| Settings | `/admin/settings` | Built | 15-01 partly ready |
| Companies, SuperAdmin | — | Not built | Platform administration screens |
| Payroll | `/payroll`, `/payroll/runs/[runId]` | Built | Runs and the run page (IMP-081); Register, Journal and Bank advice as CSV (IMP-087, IMP-089, IMP-088); Release of held salaries after approval, paid in a later bank advice batch (IMP-090); Variance vs the month before (IMP-091); Off-cycle runs from the runs list and the run header (IMP-092); the Arrears tab of This month's changes and an Arrears row in the variance (IMP-093) |
| Payslips | `/me/payroll`, `/me/payroll?tab=decl`, `/me/payroll/[lineId]` | Built in part | Payslips (IMP-081), the payslip PDF (IMP-100) and the Declaration tab (IMP-106: regime cards, six-step Form 124, save and submit; the PF contribution card and the Salary, YTD, Proofs, Tax statement, Form 16 and Advance tabs are not built, KL-101, KL-104). The top row is one column below 1100px, not 760px, until the PF card exists |
| PayrollSettings, Salary, PayrollReports | `/payroll/settings`, `/payroll/salary`, `/payroll/reports` | Built | Settings, structures and salary revisions (commit fc7da93); reports IMP-102; gratuity liability IMP-103; the Tax declarations tab IMP-107 (old-regime rows from each latest submission) |
| Declarations | `/payroll/declarations` | Built in part | IMP-106: key figures, status tabs, search, regime filter, the 480px sheet with previous/next, a change with a reason and the window. Statuses are this project's (Submitted, Draft, Not started); proofs columns, review decisions, "Remind pending" and "Export for TDS" wait for proofs (TAX-002) and email |
| Statutory, ProofVerification | — | Not built | Proof verification waits for private object storage (TAX-002) |
| Loans | `/loans`, `/payroll/loans` | Built in part | IMP-109 (API IMP-108): the employee view (key figures, product cards, the calculator from the API's quote, history with cancel, "Good to know", the 480px request form) and the payroll view (requests with approve and reject, active loans with settle early), as two routes. The gratuity panel, the exit-date estimator and the fourth key figure are IMP-110 (the 380px right column, below the loans at 1180px or less; the nominee row is not built, it needs document uploads). "Export recovery schedule", the manager step and the record sheet are not built (KL-105) |
| Onboarding, Exits | — | Not built | Employee lifecycle |
| Reimbursements | `/reimbursements`, `/payroll/reimbursements` | Built | IMP-113 (API IMP-111, payment IMP-112): the employee view, team claims, the claim drawer, the record sheet and payroll's To verify, All claims and Policy; deviations in "IMP-113 as built" |
| Tickets, Announcements, Handbook, Learning, Appraisals, Integrations | — | Not built | Outside the module list of the 2026-12-12 directive, except Handbook (policies) |
| SystemPages | `not-found`, error pages, `/unavailable`, shell 503 and 401 pages, offline banner | Built | IMP-127; 423, 410, unsupported browser and disabled module have no trigger in the app (recorded) |
| DesignSystem | — | Reference only | |

## Obsolete implementations removed

| What | Where | Why | Unit |
| --- | --- | --- | --- |
| Turning conic-gradient sign-in card border (`.acube-auth-card`, `--ac-auth-angle`) | `apps/web/app/globals.css` | Replaced by the export's glass stack | IMP-074 |
| Signed-out theme toggle | `apps/web/features/auth/theme-toggle.tsx` | Replaced by the export's sliding theme switch in `signed-out-frame.tsx` | IMP-074 |
| Photo panel shown only from 1024px, with no chips | `apps/web/app/(auth)/layout.tsx` | The export shows the panel at every width | IMP-074 |
| 56px translucent header with title and bell only | `apps/web/components/shell/app-header.tsx` | Replaced by the export's top bar | IMP-075 |
| Sidebar footer user menu | `apps/web/components/shell/user-menu.tsx` | The export puts the account menu on the avatar; the footer names the company | IMP-075 |
| Count badge on the bell | `apps/web/features/activity/notifications.tsx` | The export draws a dot | IMP-075 |

Kept as history and not active, so they are not obsolete in the app:
- `docs/reference/design/` (2026-12-02);
- `docs/reference/design-2026-12-08/`;
- the candidate overlay;
- the evidence screenshots of earlier units (`evidence/s2w6`, `evidence/s2w9` and others).
