# Responsive behaviour (mandatory)

Reference widths: 1440 (desktop), 768 (tablet), 390 (mobile). Breakpoints: see `02-design-system/breakpoints.md`.

## What the screenshots show

- **Desktop (1440):** the approved design. Authoritative.
- **Tablet (768) and mobile (390):** rendered from the same prototype pages at those widths. They are **reflows**: the prototype was designed desktop-first, and only the timesheet has a dedicated mobile design (`13-02_timesheet-mobile-layout.png`).
  - In the tablet and mobile captures, the prototype's stacked sidebar link list was hidden (only its logo row remains), because the prototype has no designed mobile navigation. The required mobile navigation is specified below.
  - Use these captures to check how cards, KPI strips, tables, toolbars and forms reflow. Do not copy any artefact that contradicts the rules below.

## Shell

| Width | Behaviour |
|---|---|
| ≥ 1100 | Floating sidebar (256/64) + panel. Two-column page layouts. |
| 900–1099 | Same shell; sidebar defaults to collapsed (64px) on first visit; page layouts become single column. |
| < 900 | Top bar (hamburger, logo mark, title, search icon, bell, avatar). Navigation in a left Sheet. No sidebar column. The panel is full width with 8px canvas margin. |

## Page header
- **≥ 900:** title and description on the left, actions on the right.
- **< 900:** actions wrap below the title. Keep at most 2 visible buttons (primary first) and move the rest into a "More" menu.
- Breadcrumbs: last two crumbs only below 900px; hidden below 640px (the top bar shows the title).

## KPI strips
4 columns ≥ 1100 · 2 columns 720–1099 · horizontally scrollable row of 160px tiles (snap) below 720, or 2 columns if there are only 4 tiles.

## Tables
- **≥ 900:** full table with sticky toolbar, header and footer.
- **< 900:** automatic card view.
  - Toolbar becomes: search (full width), then a row with Filter, Sort and Group as icon buttons with badges.
  - Status tabs become a horizontally scrollable segment.
  - The selection bar spans full width minus 16px at the bottom.
- **Exceptions** (keep table + horizontal scroll + sticky first column): payroll register, salary register, statutory contributions, tax slabs.

## Drawers, sheets, dialogs
- **≥ 640:** right drawer/sheet 480px with 12px inset; dialogs centred.
- **< 640:** full screen. Header sticky with back/close; footer sticky with actions; body scrolls. Preview-sheet previous/next buttons stay in the sticky footer.

## Forms
Two-column field grid ≥ 640 (half fields side by side); single column below. Amount and date fields keep their native mobile keyboards (`inputmode`).

## Charts
Full width below 900. Legends move under the chart. Donuts shrink to 120px. Bar charts with more than 8 bars become horizontally scrollable.

## Module specifics

| Module | Mobile behaviour |
|---|---|
| Employee dashboard | Order: greeting hero → Today (check-in) card → next holiday → leave balance → week chart → requests → projects/holidays/notifications. The check-in button stays visible near the top. |
| Timesheets | **Use the dedicated mobile layout:** week strip (7 day buttons with hours) → day header with day total → entry cards (project, client, title, actual/estimate, Jira key, edit/copy) → sticky bottom bar with week total, "Add entry" and "Submit week". The entry form is a full-screen sheet with the brief's fields. |
| Approvals | List first; tapping opens a full-screen detail with Approve/Reject in the sticky footer. |
| Payroll run | Stepper becomes a horizontal scroll strip. Approve run stays in the header. Review list before tables. |
| Salary editor | Component table becomes stacked rows (component, template amount, employee input). |
| Org chart | Pinch-zoom and drag; controls in a bottom-right floating group; minimap hidden below 640. |
| Sign-in | Card centred at full width minus 32px below 640px. Holiday card hidden below 640px. Background uses the 960px image. (Gap: the prototype's card overflows at 390px.) |
| Profile | Hero avatar 72px centred; tabs scroll horizontally. |
