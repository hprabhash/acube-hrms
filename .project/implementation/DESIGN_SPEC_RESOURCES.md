# Resource planner: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/Resources.dc.html`, 1,986 lines), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv` L63): row 12-05 "Clients & projects", "Resource planner (allocation)", route `/team/resources`, primary role `people_manager / project_manager`, roles "Project managers", notes `06-modules/clients-projects.md`. The candidate overlay has no `clients-projects.md`; the notes are in the base `design-2026-12-08/06-modules/clients-projects.md` § "Resource planner" (L28-31: "Header card and table in a card. Allocation bars per person per month, flagging over-allocation (>100%) and under-allocation. Edits change assignments (allocation %).") with the scope guard at L3 (no tasks, Kanban, Gantt, sprints or backlogs). Candidate `05-interactions/navigation-flows.md` L19 and L51 list "Resource planner\*" among the project-manager items. One file, one view: `shared:["manager","superadmin"]`, default role manager (L1967); any other stored role falls back to manager (`baseVals` L1531). The manager persona's role name is "Project manager" (`ME.manager`, L1471).

PRD: PRJ-006 "Resource planner. Project managers see allocation per person per month, with over- and under-allocation flagged, and can edit allocations." (Could, **Post-MVP**, Proposed, L269). Release scope L71: "The project manager dashboard and resource planner are post-MVP, limited to assignment and timesheet data." (SCOPE-003, PRJ-005, PRJ-006), approved as BR-SCOPE-001 (`.project/BUSINESS_RULE_DECISIONS.md` L46, L104). Related: PRJ-003 "Employee assignments" (Must, MVP, L264), PRJ-005 PM dashboard (Should, Post-MVP, L268; see `DESIGN_SPEC_PM_DASHBOARD.md`).

Every project, person, percentage, target, threshold and count in the design is illustrative, not approved. No business rule defines the utilisation target, the over-allocation or bench thresholds, or how utilisation is computed; a build takes each from data or from configurable, versioned provisional defaults with their source, and labels sample data (X-32). See "Illustrative constants".

## Anchors

- Page `.ac-page` L1030; support-view banner L1031; header card `.ig-hcard.hk-head` L1032-1044 (title L1035, subtitle L1036, actions L1038-1043, KPI strip `.hk-stats` L1044). No header tabs.
- Allocation card `.tbox` L1045-1057: head row (title + legend) L1046; `role="table"` `aria-label="Allocation by person"` L1047-1056; row `.rprow` L1049-1054 (person cell L1050, bar L1051, total L1052, "Adjust" L1053).
- Form drawer/modal L1061 onwards (kit; used by "Adjust"). No record sheet, no toolbar, no footer, no empty state is drawn for this page.
- CSS: `.rprow` grid L845-846; `.rpbar` L847-848; media queries L162, L204 (app shell ≤900px); reduced motion L235.
- Script: `NAVSETS` L1436-1468 (manager "Team" group L1444: "Resource planner", `sliders` icon, no badge; not in the superadmin, hr, payroll, admin or employee sets); `ME` L1469-1471; `baseVals` L1523-1534 (shared-role fallback L1531); `toastRun` L1668; `flash` L1681; `kpi` L1719; `acts` L1722; `tableVals` L1729 (not used by this page); `drawerVals` L1856-1891 (required check L1862, modal rule L1877, widths L1882, save L1885-1889); `sheetVals` L1892 (not used); data `PPL` L1962-1963.
- `class Component` L1964-1982: role and crumbs L1967; header action L1969; KPIs L1970-1972; rows L1973-1976; drawer `adj` L1977-1979.

## Shared frame

- Header card as in the kit: h1 "Resource planner" (24/32, 600, L1035); subtitle "Who is on which project, at what allocation, for the next few weeks. Spot over-allocation and the bench early." (L1036). Buttons 32px.
- Breadcrumbs (both roles): "Team › Resource planner" (L1967).
- Action: "Request a person" (primary, `userplus` icon, L1969). Opens no form: flash "Request sent to HR" / "Profile: React engineer, 100% for POS Modernisation from January."
- KPI strip (L1972), grid `repeat(auto-fit,minmax(180px,1fr))`, 4 cells; tone from `kpi()` (L1719):

| Label | Value (sample) | Sub-text | Colour / tone |
|---|---|---|---|
| Team utilisation | mean over people of min(100, person total), rounded = "69%" | "Target 85%" | success when ≥ 85, else warning (sample: warning) |
| Over-allocated | count of people with total > 100 = "1" | "Above 100%" | error when > 0, else fg |
| On the bench | count of people with total < 50 = "2" | "Below 50% allocated" | pri |
| Open demand | "2" (fixed) | "POS (1) · Warehouse (1)" | pri |

- Support view (superadmin, other tenant): banner "Support view · {company}" / "You're seeing this company's data as Super admin. Every action is recorded in their audit log." with "Exit support view" (L1031).

## View (manager, superadmin; L1045-1057, L1973-1976)

- Card head: h2 "Allocation · December 2026" (15/22, 600; fixed text, no month picker or previous/next) and a legend (12px, 8px swatches): "POS Modernisation" (`--c1`), "Claims Portal" (`--c2`), "Warehouse App" (`--c3`), "Internal" (`--c5`), "Unallocated" (`--surface-2`). The legend is static markup (L1046).
- Table: `role="table"` without a header row (no column headers are drawn), no search, filter, sort, group, segment, view toggle, selection, pagination or footer. Rows follow the data order.
- Row grid `.rprow` (L845): `minmax(200px,1.2fr) minmax(260px,2.4fr) 70px 90px`, gap 16px, padding 12px 16px, top border between rows.

| Column | Width | Cell |
|---|---|---|
| Person | `minmax(200px,1.2fr)` | 30px avatar (initials, colour from `person()`); name 13px/600; sub-line role 12px muted |
| Allocation bar | `minmax(260px,2.4fr)` | `.rpbar` 14px high, 7px radius, 2px gaps, track `--surface-2`; one segment per assignment, width = pct ÷ max(100, total) × 100%, colour per project; `title` "{project} · {pct}%"; `role="img"` `aria-label` "{project} {pct}%, …" or "Unallocated" |
| Total | 70px | "{total}%", right-aligned, 700; error colour when > 100, warning when < 50, else fg |
| Action | 90px | ghost button "Adjust" (28px) |

- Over-allocated people's bars are scaled to their total, so the bar is always full-width and the overflow shows only through the red total; the track shows "Unallocated" grey for totals under 100.
- Rows (`PPL`, L1962-1963):

| Person | Role line | Assignments | Total |
|---|---|---|---|
| Divya Natarajan | Senior Software Engineer | POS Modernisation 60, Claims Portal 30, Internal 10 | 100% |
| Arjun Mehta | Software Engineer | POS Modernisation 80, Warehouse App 40 | 120% (error) |
| Meena Krishnan | Software Engineer | Claims Portal 100 | 100% |
| Farhan Ahmed | QA Engineer | POS Modernisation 50, Claims Portal 30 | 80% |
| Kavya Iyer | Software Engineer | Warehouse App 50 | 50% |
| Rahul Menon | Associate Engineer · joins 7 Dec | (none) | 0% (warning) |
| Sneha Pillai | UX Designer | POS Modernisation 40, Claims Portal 40, Internal 20 | 100% |
| Vikram Iyer | Senior Engineer | Internal 20 | 20% (warning) |

## Form: "Adjust allocation" (L1976-1979)

- Entry: "Adjust" on any row. The form always opens preset to "POS Modernisation" and "20", whatever the person's current assignments.
- Kit drawer with four fields → centred 480px modal (L1877, L1882); no subtitle, footer text or note. Save "Save allocation".
- Fields:
  1. "Project" * segmented choice: "POS Modernisation", "Claims Portal", "Warehouse App", "Internal".
  2. "Allocation (%)" * number (no min, max or step).
  3. "From" date, half width, optional.
  4. "Until" date, half width, optional.
- Validation, after a save attempt only: "Project is required.", "Allocation (%) is required." Nothing else is checked: range, over 100, negative values, decimals, From after Until, dates outside the project or the month.
- Save: toast loading "Saving…" (1100 ms), success "Allocation updated" / "{project} · {pct}%". No failure state.
- Effect (L1979): the person's segment for that project is removed and, if pct > 0, re-added with the new value at the end of the bar. "From" and "Until" are ignored. A value of 0 removes the project from the person (an implicit "end"). KPIs and totals recompute.

## Lifecycle and rules applied by the script

- No states: an allocation is a (person, project, percent) triple for the displayed month. There is no draft, proposal, approval or history.
- Derived flags: over-allocated when total > 100; bench when total < 50 (includes people with no assignment, such as a joiner); utilisation = mean of totals capped at 100. Thresholds are literals in L1970-1972, L1975.
- "Request a person" and "Open demand" imply a staffing-request (demand) object routed to HR; none is modelled.

## Responsive behaviour

- KPI strip reflows (`auto-fit`, min 180px).
- `.rprow` has no breakpoint: its minimum is 200 + 260 + 70 + 90 + 3 × 16 gap + 32 padding ≈ 700px, and the card has `overflow:hidden` with no horizontal scroll wrapper, so at tablet-portrait and phone widths the total and "Adjust" columns would be clipped. The base notes promise "responsive reflow" (mapping L63); no reflow is drawn.
- Legend wraps (`flex-wrap`). ≤900px: app shell stacks (L204). ≤720px kit toolbar rule (L162) is irrelevant (no toolbar). Modal max width `calc(100% - 24px)`. Reduced motion turns animations off (L235).

## Illustrative constants (not approved)

- "Target 85%" utilisation; over-allocation above 100%; bench below 50%; "Open demand" "2" "POS (1) · Warehouse (1)".
- Month "December 2026"; projects "POS Modernisation", "Claims Portal", "Warehouse App", "Internal" and their colours; drawer preset "POS Modernisation" 20%.
- Request text "Profile: React engineer, 100% for POS Modernisation from January."
- People: Divya Natarajan, Arjun Mehta, Meena Krishnan, Farhan Ahmed, Kavya Iyer, Rahul Menon ("joins 7 Dec"), Sneha Pillai, Vikram Iyer; manager Karthik Raman: fictional sample data.

## Inconsistencies and open questions

- Roles: the design is shared with manager and superadmin only. `docs/product/ROLE_PERMISSION_MATRIX.md` L94 gives "Resource planner" project_manager "V E p" and hr "V a", and nothing to employee, people_manager, payroll, finance_viewer, it_admin or org_admin; L36 lists the resource planner under `project_manager`. HR has no design surface (no nav item; a stored hr role falls back to the manager view), and superadmin (platform) is given tenant data without a nav entry (L1464-1466 has none). The design's single "manager" persona merges people_manager and project_manager (mapping L63 "people_manager / project_manager"); the matrix gives people_manager nothing here.
- Who appears: the rows look like the manager's team (they include a joiner with no assignment), while the matrix scope is "p" (own projects) and `assignManage` allows `[project, all]` only (`openapi/src/paths/projects.yaml` L117-120). `assignView` (L113-116) allows team, project or all; with project scope only, the person's allocation on other managers' projects (needed for the over-allocation total) is hidden. Whether the planner lists people by team, by assignment to the PM's projects, or company-wide is not specified.
- Editing other managers' projects: the drawer lets the manager change any project, including "Internal" and projects they may not manage; the contract only allows writes on projects the caller manages (project scope) or all.
- Per assignment vs per person: the design edits a (person, project) percentage for a month and ignores "From"/"Until"; the API changes an assignment row (`updateAssignment`: end date, allocation, billability or role; L459-462), refuses overlapping assignments of the same person to the same project (409, L410-411) and keeps one allocation for the assignment's whole date range. A change "from 1 Jan" needs ending one assignment and creating another; this split is not designed.
- Limits: the table allows 0 < allocation ≤ 100 per assignment (`db/migrations/00006_approvals_projects.sql` L98); the drawer accepts any number and uses 0 to remove. Removal should be "End assignment" (base notes L16; PRD PRJ-003). Totals above 100 across projects are allowed and must be flagged by the application (migration L89-90, contract L411), which matches the design.
- Month: PRD and base notes say "per person per month"; the design shows one fixed month and the subtitle says "for the next few weeks". No month navigation, no week view, and no rule for an assignment that starts or ends mid-month (pro rata or not).
- Utilisation: "Team utilisation" here is allocation-based (planned %), while PRD release scope says "limited to assignment and timesheet data" and the PM dashboard's utilisation is timesheet hours against a 40 h week (`DESIGN_SPEC_PM_DASHBOARD.md` L98, L110). Two different "utilisation" numbers on two PM screens; neither definition, the 85% target nor the 50% bench threshold is an approved rule.
- Demand: "Request a person" and "Open demand" introduce staffing requests to HR, which are not in the PRD (PRJ-001 to PRJ-008), the matrix, or the scope guard (base notes L3), and have no form. Treat as out of scope until the owner decides.
- "Internal" is drawn as a project; whether non-project time is a project in the master (with a client) or a separate category is not specified.
- Billability is not shown; PRJ-007 / BR-PRJ-001 require billable on every assignment (`createAssignment` requires `billable`), so a create-from-planner path would need it. Rates must never appear here (PRJ-007).
- Accessibility: `role="table"` with no column headers; the total's warning/error state is colour only; the bar's `aria-label` lists projects but not the total; "Adjust" has no person in its accessible name. Candidate accessibility rules win.
- Joiner "joins 7 Dec" counts as bench for the whole month; how dates of joining, leave and exits affect availability is not specified.

## Build notes

- Existing API covering parts (`openapi/src/paths/projects.yaml`): `listProjectAssignments` (L374; per project, optional `onDate`, `assignView` scopes team/project/all, never rates), `createAssignment` (L406; `billable` required, 409 on overlap, audit `project.assignment_created`), `updateAssignment` (L459; end date, allocation, billability or role; `If-Match`; audit `project.assignment_updated`), `listProjects`/`getProject` (L231, L314). `openapi/src/paths/me.yaml` `listMyAssignments` (L379) is own-only. `openapi/src/paths/timesheets.yaml` `listMyTimesheetProjects` (L175) is own-only. No operation returns assignments across projects per person, per team or per month, and no operation computes allocation totals or utilisation.
- Existing tables: `projects` and `project_assignments` (`db/migrations/00006_approvals_projects.sql` L63-111; `allocation_percent numeric(5,2)` 0-100, inclusive `start_date`/`end_date`, overlap exclusion per project and employee); write scope policies and `app.bound_user_covers_project` (`db/migrations/00022_project_scope.sql` L1-11, L28-31, L63-66; reads company-wide in the database, narrowed by the API). Timesheet tables in `db/migrations/00026_timesheets.sql` (actuals, if the planner ever shows them).
- New work needed: a read model/endpoint such as "allocation by person for a month" (people in the caller's scope, each with their assignments overlapping the month across all projects and the summed percent, flags computed server-side from configurable thresholds), a permission and scope decision for it (matrix "V E p" vs the need to see allocations on other projects; HR "V a" read), a route (`/team/resources` per mapping L63) and the screen. Edits can reuse `createAssignment`/`updateAssignment` if the UI works per assignment (end + new assignment for a dated change). Staffing requests ("Request a person", "Open demand") would need new tables and API and an owner decision; none exists. No new table is needed for allocations themselves. Post-MVP per PRD (PRJ-006, BR-SCOPE-001).
