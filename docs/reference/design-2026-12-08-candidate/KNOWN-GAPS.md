# Known gaps and deviations

These are listed honestly so nothing is assumed to be designed when it is not. Each has a resolution the developer should follow unless design says otherwise.

## A. Not designed in the prototype (specified in text only)

| # | Gap | Resolution |
|---|---|---|
| A1 | **No designed mobile navigation.** The prototype stacks the full sidebar above the page at narrow widths. In tablet/mobile screenshots the link list was hidden to show the page reflow. | Build the top bar + left Sheet navigation in `07-developer-handoff/responsive-behavior.md`. |
| A2 | **Only the timesheet has a dedicated mobile layout** (13-02). All other tablet/mobile screenshots are automatic reflows of desktop pages. | Follow responsive-behavior.md (tables → card view, full-screen drawers, stacked layouts). Do not copy reflow artefacts. |
| A3 | **Sign-in card overflows at 390px**; the holiday card overlaps. | Card full width minus 32px; hide holiday card below 640px. |
| A4 | Tables at mobile widths show the desktop table (horizontal overflow) in screenshots. | Card view below 900px, except the listed wide financial tables. |
| A5 | No skeleton/loading screens drawn per page (only the pattern). | Use `05-interactions/loading-and-error-states.md`; skeletons mirror the final layout. |
| A6 | Payslip, letter and Form 130 PDFs are designed as on-screen previews, not print-ready PDF templates. | Generate server-side from the preview layout (A4, 16mm margins); design review of the first output. |
| A7 | Email/Teams notification templates exist as editable text in Integrations, not as designed HTML emails. | Simple branded HTML email layout (logo, body, one button). |
| A8 | No favicon / PWA icon PNG set. | Export from `logo-mark-light.svg` (16, 32, 180, 192, 512). |
| A9 | Permission-denied variants of each page are not drawn individually. | Use the 403 system page (15-05) and hide the menu item. |

## B. Deviations between the prototype and the brief (follow the brief)

| # | Prototype | Implement |
|---|---|---|
| B1 | Timesheet entry uses one combined "Client · Project" select. | Two dependent selects: client, then assigned project (same styling). |
| B2 | Timesheet has an extra optional "Done %" field (legacy parity, requested earlier). | Keep optional; hideable by setting. Not a task feature. |
| B3 | "Viewing as" role switcher in the prototype header/sidebar. | Remove. Menu = union of the user's permissions (navigation-flows.md §2–4). |
| B4 | Manager/HR/admin roles land on their own dashboards in the prototype. | Everyone lands on the employee portal (`/`); other dashboards are menu items. |
| B5 | Integrations shows a Jira Cloud card. | Timesheets keep manual Jira references; no Jira API. Treat the card as future/optional or hide it. |
| B6 | Radius varies (4/6/8px) across some controls. | Normalised: 8px controls, 6px small buttons, 10–14px cards/panels (tokens). |
| B7 | Onboarding uses a stage-column board. | Keep — it is an HR pipeline, not project management. No Kanban for projects. |

## C. Needs a decision or verification

| # | Item | Owner |
|---|---|---|
| C1 | **Contrast:** control borders (`--ac-border-strong`, `--ac-input`) ≈1.5:1 vs 3:1 required (WCAG 1.4.11). **Candidate r1 (approved 2026-12-08):** `--ac-input` aliases the existing `--ac-muted` (5.90:1 light, 7.30:1 dark), with no new colour. `--ac-border-strong` stays for grouping borders only. See `ACCESSIBILITY-REPORT.md`. | **Approved**, owner, 2026-12-08 |
| C2 | `--ac-faint` (2.2–2.8:1) must never be used for placeholders or meaningful text. | Dev rule |
| C3 | Income-tax Act 2025 section numbering for deductions (80C, 80D, 24(b) shown with old names), perquisite values and exempt limits. | ACube CA |
| C4 | Statutory rates/thresholds (EPF wage cap, ESI limit, PT and LWF slabs, labour-code wage definition) are prototype values as of Dec 2026. | Payroll / CA — confirm before go-live |
| C5 | Shared learning-platform passwords: confirm the vendor terms allow shared accounts. | IT admin |
| C6 | Org-chart library choice (React Flow vs custom). | Dev lead |

## D. Package limits

- Screenshots are rendered from the prototype with mock data; names, figures and dates are illustrative.
- Tablet/mobile screenshots of desktop-designed pages are reference reflows, not approved mobile designs (see A2).
- Prototype source (`08-prototype-source`) is a design reference only; it is not production code and includes demo-only controls.
| C7 | *(Candidate r1, X-32: labelled illustrative in leave.md, loans.md, payroll.md and approvals.md.)* Prototype sample values added 3–8 Dec: personal-loan terms (₹3,00,000 limit; interest-free to ₹20,000, then 6% p.a.), 40% of net-pay guideline, laptop repair budget (₹38,000), leave totals (18 / 8 / 8), profile bio and team list. | Payroll / HR / IT — confirm or replace |
| C8 | ~~16-03 Account activation: steps and fields are as prototyped.~~ **Candidate r1 (X-26):** replaced by one-step token acceptance (16-03-c1), built to the contract (`inspectInvitation`, `acceptInvitation`). | Resolved in candidate |

## E. Candidate r1 open items

| # | Item | Owner |
|---|---|---|
| E1 | ~~Canonical employee payroll and projects routes (X-28).~~ **Resolved, owner, 2026-12-08:** `/me/payroll` and `/me/projects` (`X28-ROUTE-COMPARISON.md`). | Resolved |
| E2 | Security notification types, titles and email kinds; Stage D audit names; refusal recording (Stage D proposal §2–4). | Owner |
| E3 | Permission codes for recovery actions, second-admin and suspension requests, admin listing of other users' sessions, **role editing (04-08) and invitation revocation (04-09)**. | Owner, Prompt 07 |
| E4 | `invitation_max_seconds`, `email_verification_seconds`, `first_admin_reissue_min_seconds`. Screens show the server's date only. | Owner |
| E5 | Tooltip `#1D1D1F` has no token. **Candidate r1 (approved 2026-12-08):** tooltip uses `--ac-popover`, `--ac-fg`, `--ac-border` and `--ac-shadow-pop` (15.69:1 light, 14.24:1 dark). | **Approved**, owner, 2026-12-08 |
| E6 | Tamil UI translation is not approved; the candidate checks Tamil rendering only (`LOCALISATION.md`). | Owner |
| E7 | Original `.dc.html` prototypes need `support.js`, which is not shipped, so existing screenshots cannot be re-exported; their corrections are in the specs. | Design |
| E8 | Role editor (04-08): no contract operation (`listRoles`: "cannot be created or edited yet") and no permission code. Effective-permissions preview needs a server answer. | **Blocked** pending explicit owner approval and the contract change. Do not implement role creation or editing |
| E9 | Invitation administration (04-09): no revoke-without-re-send operation or code (`admin_revoke_invitation`); `listUsers` carries no invitation expiry. | **Blocked** pending explicit owner approval and the contract change. Do not implement revocation |
| E10 | Platform first enrolment (16-05): v16 11.6 requires the operator's one-time enrolment code, but `startPlatformTotpEnrolment` takes no request body. Contract change needed. Platform self-service password change has no operation. | **Blocked** (first enrolment) pending explicit owner approval and the contract change |
| E11 | Settings 15-01: only the BR-SEC-001 security section is designed. The other sections of the original spec (company profile, logo and seal, dashboard cards, formats, payroll, attendance, notifications, IP allow-list) have no approved rules or contract operations. Platform minimums for the security values are pending. | Owner |
| E12 | Accessibility not tested with a screen reader, on physical devices, at 200% browser zoom, or with Windows High Contrast. Focus trapping, focus return and error-summary focus movement are specified but not implemented in the static prototypes (`ACCESSIBILITY-REPORT.md` §6). | Prompt 07 testing; recorded as untested in the approval |
| E13 | Dark-theme input borders at `--ac-muted` (7.30:1) read visibly heavier than the approved look; the owner may prefer it. The next lighter neutral token, `--ac-faint`, is below 3:1 (2.24:1 light, 2.84:1 dark), so `--ac-muted` is the lightest existing neutral that passes. | **Accepted visual trade-off**, owner, 2026-12-08 |
