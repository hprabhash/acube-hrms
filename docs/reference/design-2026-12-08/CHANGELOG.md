# Changelog

## 8 Dec 2026 — handoff refresh

The prototype was refined between 2 and 8 Dec 2026. This refresh brings every screenshot, spec and mapping in line with it. The previous package is kept as `ACUBE-DESIGN-HANDOFF_2026-12-02.zip`.

**Screens:** 67 → **75** (8 new). All 75 screens were re-exported (desktop 1440 / tablet 768 / mobile 390 · light and dark). Screen IDs are unchanged; two titles were renamed to match the new tab labels.

### New screens

| ID | Screen | Why |
|---|---|---|
| 02-05 | Companies · billing | Billing tab in the company sheet (plan, seats, invoices, payment method); not captured before |
| 02-06 | Companies · branding | Branding tab (logo, colours, sign-in preview); not captured before |
| 05-04 | IT approvals | IT admins had been routed to the manager's timesheet approvals; they now have their own queue |
| 08-14 | My payroll · year to date | Redesigned YTD tab (stats, net pay chart, table without horizontal scroll) |
| 08-15 | Payroll reports · cost by department | New report tab |
| 09-04 | Investment proofs (employee upload) | Redesigned Proofs tab (one card per declared item) |
| 11-05 | Asset requests (IT admin) | The admin view of My assets was not captured before |
| 16-03 | Account activation (new joiner) | Invited joiner activation flow (verify → password → personal → bank → documents); in the prototype but not captured before |

### Renamed

| ID | Was | Now |
|---|---|---|
| 01-02 | My profile · At a glance | My profile · Overview |
| 01-03 | My profile · Bank, IDs & travel | My profile · Bank & IDs |

### App-wide pattern changes (component spec §22, §27–34)

- **Page header card** on every page: title, description and actions in one card; stats and/or tabs inside it where the page has them (§27).
- **Stats strip** replaces separate KPI tiles (§28).
- **Tables inside cards** (boxed table) on list pages; edge-to-edge on full-width pages; column widths tuned so tables fit 1440px (§29).
- **Panels** with a header row and divider for side cards (§30) and **rich table cells** (entity, status with sub-line, stage, meter, timeline) (§31).
- **Sidebar item states** redesigned: icon tile, hover card, selected gradient + solid icon tile + left bar (§22).
- New compositions: section navigator (§32), option card (§33), upload drop zone (§34), range slider.

### Redesigned screens (existing IDs)

| Area | Screens | What changed (details in the module spec) |
|---|---|---|
| Employee portal | 01-02, 01-03, 01-07, 01-08 | Profile tabs inside the profile card, new Overview layout; Help desk common requests grid; Learning cards with hidden sign-in details and fewer charts |
| HR | 03-04, 03-05, 03-06 | Onboarding HR view (stats, joining calendar, attention list, pipeline board); Exits header card; Appraisal cycle edge-to-edge stepper and new tabs |
| Approvals | 05-01, 05-02, 05-03 | Header + tabs in a card; tables boxed |
| Attendance & leave | 06-01, 06-02, 06-03, 07-01 | Header cards; leave balances in the header; redesigned holidays and who's-away cards; requests table without scroll |
| Payroll | 08-01 … 08-13 | Payroll run split into header (with tabs) / steps / stats cards and a review check grid; salary structures, settings, statutory, reimbursements in cards; Payroll reports full-width redesign; employee payroll header + tabs in one card |
| Tax | 09-01, 09-02, 09-03 | Declaration section navigator and one consistent form layout; proofs redesign; payroll tables boxed |
| Loans | 10-01 | Employee page redesigned (borrowing options, loan planner, history, policy, gratuity projection) |
| Assets | 11-01 … 11-04 | My assets list + shortcuts; IT pages header cards and rich tables |
| Projects & timesheets | 12-03, 12-04, 12-05, 13-01 | Header cards with stats; PM projects in cards; timesheet status strip and week summary |
| Reports | 14-01, 14-02 | Header card; full-width reports |
| Settings & admin | 15-01, 15-02 | Settings redesign (stats, grouped section library, field-group cards, floating save bar); platform usage & health card |

### Unchanged

Design tokens, colours, typography (Inter, Noto Sans Tamil for Tamil), spacing, breakpoints, navigation structure (apart from the IT admin Approvals link), sign-in (16-01, 16-02), system pages, design-system board, timesheet mobile layout.
