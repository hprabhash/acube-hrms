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
| C1 | **Contrast:** control borders (`--ac-border-strong`, `--ac-input`) ≈1.5:1 vs 3:1 required (WCAG 1.4.11). Proposed fix in accessibility.md §1. | Design sign-off |
| C2 | `--ac-faint` (2.2–2.8:1) must never be used for placeholders or meaningful text. | Dev rule |
| C3 | Income-tax Act 2025 section numbering for deductions (80C, 80D, 24(b) shown with old names), perquisite values and exempt limits. | ACube CA |
| C4 | Statutory rates/thresholds (EPF wage cap, ESI limit, PT and LWF slabs, labour-code wage definition) are prototype values as of Dec 2026. | Payroll / CA — confirm before go-live |
| C5 | Shared learning-platform passwords: confirm the vendor terms allow shared accounts. | IT admin |
| C6 | Org-chart library choice (React Flow vs custom). | Dev lead |

## D. Package limits

- Screenshots are rendered from the prototype with mock data; names, figures and dates are illustrative.
- Tablet/mobile screenshots of desktop-designed pages are reference reflows, not approved mobile designs (see A2).
- Prototype source (`08-prototype-source`) is a design reference only; it is not production code and includes demo-only controls.
| C7 | Prototype sample values added 3–8 Dec: personal-loan terms (₹3,00,000 limit; interest-free to ₹20,000, then 6% p.a.), 40% of net-pay guideline, laptop repair budget (₹38,000), leave totals (18 / 8 / 8), profile bio and team list. | Payroll / HR / IT — confirm or replace |
| C8 | 16-03 Account activation: steps and fields are as prototyped; confirm against the invitation/activation API before build. | Dev lead |
