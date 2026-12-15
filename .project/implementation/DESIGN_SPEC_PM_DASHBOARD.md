# Project manager dashboard: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/PMDashboard.dc.html`, 1,562 lines), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv`): row 12-04 "Project manager dashboard" (`/team/projects`, role `people_manager / project_manager`, audience "Project managers", notes `06-modules/clients-projects.md`, which exists only in the base `docs/reference/design-2026-12-08/06-modules/` (L23-26), not in the candidate overlay). Requirements: PRD PRJ-005 (Should, Post-MVP, Proposed: "timesheet compliance, hours by project, utilisation, pending timesheet approvals and budget vs logged hours for their projects"), SCOPE-003 / BR-SCOPE-001 / conflict X-22 (resolved 2026-12-05: post-MVP, "limited to assignment and timesheet data"). Permission matrix (`docs/product/ROLE_PERMISSION_MATRIX.md`): `project_manager` "Own projects: dashboard, assignments, resource planner" (L36); Approvals inbox "V A p (timesheets, X-18)" (L86); Timesheets "V p" (L95); Reports "V X p" (L107). Inventory (`DESIGN_2026-12-12_INVENTORY.md` L42): "PMDashboard | — | Not built | Project manager dashboard (KL-97)".

One view only. The page is not role-shared: `baseVals` is called with `role:"manager"` and no `shared` list (L1512), so it always renders the "Project manager" persona Karthik Raman (L1295) and stores `acube.role=manager`. The manager sidebar's "Dashboard" item points here (L1267). There are no tabs, forms, record sheets, row actions or page-specific toasts: the page is read-only, with two links to Approvals.

Every name, count, hour, percentage, date, budget and flag in the design is illustrative, not approved. Utilisation's "40 h a week minus approved leave" and the over-utilisation thresholds are not business rules anywhere (BR-TIM-001 open); who approves timesheets is open (X-18, BR-APR-001); budget warning thresholds are not decided. A build must take each from data or from configurable, versioned provisional defaults with their source, and label sample data (X-32). See "Illustrative constants" at the end.

## Anchors

- Page `.ac-page` L1003-1103 (max-width 1280px, padding 24px 28px 56px, gap 20px).
- Header card `section.ig-hcard` L1004-1014: date line L1007, h1 L1008, subtitle L1009, primary link button L1011, KPI strip `.hk-stats` L1013.
- Row 1 (flex, wrap, gap 20px) L1016-1047: "Weekly team utilisation" L1017-1034 (list L1019-1033, row grid L1021); "Needs your attention" L1036-1046.
- Row 2 L1049-1084: "Approval trend" L1050-1065 (legend L1051, bars L1052-1063, footnote L1064); "Hours against budget" L1067-1083 (project meters L1070-1076, November split L1077-1081).
- "Waiting for your approval" table L1086-1102 (header L1087, header row L1090, rows L1091-1099).
- Shell overlays: keyboard shortcuts dialog L1106-1123; search palette L1124-1153; toast L1155-1185.
- CSS: header card `.ig-hcard` L583-585; KPI strip `.hk-stats`/`.hk-stat` L652-656, L690; media queries L162, L204, L326, L341, L364; reduced motion L235, L268.
- Script: icons `P` L1191-1259; `NAVSETS.manager` L1266-1270; `ME.manager` L1295; `SCOPE.manager` L1311; `VIEWS` L1315; `person()` avatar colour hash L1326-1330; `baseVals` L1347-1418; `PEOPLE_IDX` L1419-1426; `toastView`/`toastRun`/`flash` L1471-1508.
- `class Component` L1510-1558: `baseVals` call (crumbs, roleInfo) L1512-1513; KPI builder `K` L1514; KPIs L1515-1521; utilisation data `U` L1522 and mapping L1523-1532; flags L1533-1540; trend data L1541 and mapping L1542-1544; budget L1545-1548; queue L1549-1555.

## Shared frame

- Breadcrumbs "Team › Dashboard" (L1512). Sidebar "My workspace › Dashboard" is current (L1267); "Team › Approvals" shows badge 9 (L1268).
- Role scope text in the account menu: `SCOPE.manager` "You approve timesheets, leave and WFH for your direct reports only." (L1311). The `roleInfo.scope` passed at L1513 ("You see timesheets, leave and WFH for your direct reports only.") is not used by `baseVals` (it reads `SCOPE[role]`, L1382).
- Header card (14px radius, 18px 20px padding): date line "Tuesday, 1 December 2026" (12px/500 muted, L1007); h1 "Team timesheets" (24/32, 600, L1008); subtitle "8 people on Kaveri Retail · POS Modernisation and Meridian Health · Claims Portal" (13px muted, L1009). Right: primary link button (32px, 8px radius, 13px/600, check-circle icon) "Review 6 timesheets", `href="Approvals.dc.html"` (L1011).
- Cards: every section is a card (10px radius, border, shadow) with a heading block (h2 15/22 600, sub 12/18 muted, padding 18px 20px 12px) and `aria-labelledby` on the h2's span.

## KPIs (L1515-1521)

Strip `grid repeat(auto-fit,minmax(180px,1fr))`, five cells, 17px icon in a tinted chip; sub-text colour `dc` (muted unless given).

| Label | Value (sample) | Sub-text | Tone (chip) | Sub colour |
|---|---|---|---|---|
| Assigned employees | "8" | "On 2 projects" | primary | muted |
| Timesheets pending | "6" | "Week of 23 – 29 Nov" | warning | warning |
| Submitted hours | "228.5 h" | "In those 6 timesheets" | info | muted |
| Approved · Nov | "1,128 h" | "Billable to clients" | success | muted |
| Rejected · Nov | "3" | "Returned for fixes" | error | muted |

All five values are literals; none is computed from the page's data (228.5 happens to equal the utilisation sum).

## "Weekly team utilisation · 23 – 29 Nov" (L1017-1034)

- Section `flex:1.5 1 520px`. Sub "Logged hours ÷ available hours (40 h a week minus approved leave). The line marks 100%." Right: team figure (22/28, 600) `teamUtil` and "team, submitted only" (12px muted).
- List (`role="list"`, gap 12px), one row per person, grid `180px minmax(0,1fr) 96px` gap 14px: 26px avatar (initials, hashed colour) + name (13px, ellipsis); bar (10px, 3px radius, surface-2) with fill width `min(100, r / 1.2 × 100)%` and a 1px marker at 83.3% (= 100% of available); right "{pct} · {logged} / {available} h" (pct bold fg; rest 12px muted).
- Rules (L1524-1532): r = logged ÷ available; fill warning when r > 1.08, else `--c2`; pct = round(r × 100) + "%"; hours to one decimal. Not submitted → no fill, "—" and "not submitted" in warning colour. Team figure = Σ logged ÷ Σ available over submitted people only.
- Rows (L1522): Divya Natarajan 41.5/40 (104%); Arjun Subramanian 40/40 (100%); Meena Krishnan 38.5/40 (96%); Vignesh Murugan 44/40 (110%, warning); Sneha Pillai 24/24 (100%); Farhan Ahmed 40.5/40 (101%); Ravi Shankar not submitted; Karan Mehta not submitted. Team 228.5 / 224 = "102%".
- The bar is `aria-hidden`; the numbers are the accessible text. No empty state is drawn.

## "Needs your attention" (L1036-1046)

- Section `flex:1 1 320px`. Sub "Flags from this week's submissions". Rows (12px 20px, top border): 28px tinted icon tile (warning triangle or info circle), title (13px/500), sub (12px muted). Not interactive. No empty state.
- Flags (L1535-1540), verbatim:
  1. warning "Vignesh Murugan logged 110% of available hours" / "Second week in a row · mostly UAT support on KRT-1040"
  2. warning "2 timesheets not submitted for 23 – 29 Nov" / "Ravi Shankar (joined 12 Nov), Karan Mehta (last day 4 Dec)"
  3. warning "Claims Portal is at 88% of budgeted hours" / "Project ends 15 Jan 2027 · about 190 h left"
  4. info "Sneha Pillai's timesheet reflects 2 days of approved leave" / "Available hours adjusted to 24 h"
- Implied rules (not stated as such): over-utilisation flag, missing-submission flag, budget flag at ≥ 85–88%, leave-adjustment info. "Second week in a row" and "mostly UAT support on KRT-1040" need history and entry-level Jira keys.

## "Approval trend · last 6 weeks" (L1050-1065)

- Section `flex:1.5 1 520px`. Sub "Hours submitted vs hours you approved, by week". Legend: square 10px `--c4` "Submitted", `--c2` "Approved".
- Chart: `role="img"` with `aria-label` = "Submitted vs approved hours per week: {week} {S} submitted, {A} approved; …" (last week "pending", L1544). Grid of 6 equal columns, gap 18px, height 190px; each column: gap label above (11px muted), two bars (130px track, 3px top radius), week label below (12px muted).
- Scale (L1543): bar px = round(hours / 250 × 130); last week's approved bar is a 4px stub; gap label = S − A + " h", last week "pending".
- Data (L1541): weeks "19 Oct", "26 Oct", "2 Nov", "9 Nov", "16 Nov", "23 Nov"; submitted 216, 234, 230, 240, 228, 236; approved 212, 230, 224, 238, 226, (pending). Gaps 4 h, 4 h, 6 h, 2 h, 2 h, "pending".
- Footnote (top border, 12px muted, L1064): "Numbers above the bars are hours not yet approved: returned for correction, rejected, or still pending. Median turnaround 1.2 days."

## "Hours against budget" (L1067-1083)

- Section `flex:1 1 320px`. Sub "Approved hours to date vs budgeted hours on the project master".
- Per project (gap 18px): name (13px/500) and pct (600, tone colour) on one line; 8px bar (4px radius, surface-2) filled to pct (`--c2`, or warning); "{used} of {total}" left and "{ends}" right (12px muted). Rows (L1546-1547): "Kaveri Retail · POS Modernisation" 65%, "3,120 h of 4,800 h", "Ends 31 Mar 2027" (normal); "Meridian Health · Claims Portal" 88% (warning fill and text), "1,410 h of 1,600 h", "Ends 15 Jan 2027". No computed threshold: tones are literals.
- November split (top border, L1077-1081): label "Approved in November · 1,128 h" (12px/600 fg-2); 10px stacked bar, 2px gaps, flex weights 812 (`--c2`), 286 (`--c4`), 30 (`--c6`), `aria-hidden`; legend text "POS Modernisation 812 h", "Claims Portal 286 h", "Internal 30 h". No colour keys in the legend, so the bar is decorative only.

## "Waiting for your approval" (L1086-1102)

- Full-width card. Sub "Oldest first". Right link "Open approvals" with chevron, `href="Approvals.dc.html"` (13px/500).
- `role="table"` `aria-label="Waiting for your approval"`, min width 680px, scrolls sideways (`overflow-x:auto`). Header row uppercase 11px/600 muted, letter-spacing .06em. Columns `minmax(180px,2fr) 140px 130px 90px 90px`: Employee (`rowheader`, 500); Type (22px neutral chip, surface-2); Period (fg-2); Amount (right, 600); Waiting (right; warning colour for 4 days, fg-2 otherwise).
- Rows (L1550-1554): Sneha Pillai · Timesheet · 23 – 29 Nov · 24.0 h · 4 days; Arjun Subramanian · Timesheet · 23 – 29 Nov · 40.0 h · 4 days; Meena Krishnan · Timesheet · 23 – 29 Nov · 38.5 h · 3 days; Divya Natarajan · Work from home · Fri 4 Dec · 1 day · 1 day; Divya Natarajan · Timesheet · 23 – 29 Nov · 41.5 h · 2 days.
- No row action, no link per row, no selection, no sorting/filtering, no footer, no empty state. Decisions happen on Approvals only.

## Lifecycle and rules applied by the script

- None is stateful. The page derives only: utilisation percentages, fill and warning colour (r > 1.08), team utilisation, trend bar heights and gaps. Everything else is literal.
- Timesheet statuses implied: submitted, approved, returned for correction ("Returned for fixes"), rejected, pending, not submitted. The KPI "Rejected · Nov" sub "Returned for fixes" treats rejected as returned (as TIME-005: "A rejected week returns to draft").
- Available hours = 40 h a week minus approved leave (sub-text and flag 4); Sneha's 24 h = 40 − 2 × 8. No holidays, part-time or joining/leaving pro-rating is stated, although Ravi (joined 12 Nov) and Karan (last day 4 Dec) both show 40 h available.
- Scope: the header speaks of "8 people on" two projects (the PM's projects), while the role scope text says "direct reports only"; the queue mixes project timesheets with a WFH request (a reporting-line approval).

## Responsive behaviour

- Rows of cards wrap (`flex-wrap`); basis 520px (wide card, `flex-grow 1.5`) and 320px (narrow); below about 860px of content width each card takes a full row.
- KPI strip reflows (`auto-fit`, min 180px). ≤900px: app shell stacks (sidebar on top), selection/sticky offsets change (L204, L326, L364). ≤720px: toolbar rules (unused here) (L162, L341).
- Utilisation rows keep the fixed `180px … 96px` grid at every width (no breakpoint): at 390px the bar shrinks to roughly 40px. The trend grid keeps six columns and 18px gaps. The approval table keeps 680px and scrolls sideways.
- Reduced motion turns animations off (L235, L268).

## Illustrative constants (not approved; BR-TIM-001, BR-APR-001 and X-18 open)

- Dates: "Tuesday, 1 December 2026"; week "23 – 29 Nov"; trend weeks 19 Oct to 23 Nov; "Ends 31 Mar 2027", "Ends 15 Jan 2027"; "Fri 4 Dec"; "joined 12 Nov", "last day 4 Dec".
- Available hours 40 h/week minus approved leave; over-utilisation colour above 108%; bar scale 120% full width; chart scale 250 h; budget warning at 88% (literal).
- KPI literals: 8 employees on 2 projects; 6 pending; 228.5 h; 1,128 h approved in November "Billable to clients"; 3 rejected; "Median turnaround 1.2 days"; header button "Review 6 timesheets"; sidebar Approvals badge 9.
- Budgets: POS Modernisation 3,120 / 4,800 h; Claims Portal 1,410 / 1,600 h, "about 190 h left"; November split 812 / 286 / 30 h.
- People: Karthik Raman (PM), Divya Natarajan, Arjun Subramanian, Meena Krishnan, Vignesh Murugan, Sneha Pillai, Farhan Ahmed, Ravi Shankar, Karan Mehta: fictional sample data. Clients Kaveri Retail, Meridian Health; Jira key KRT-1040.

## Inconsistencies and open questions

- Approver (X-18, open): the page is a project-manager dashboard ("8 people on" two projects; budget per project), but "Waiting for your approval" includes a WFH request and the role scope says "direct reports only". Who decides a project member's timesheet when the reporting manager is not the PM is unresolved; the API today routes timesheets to `app.leave_approver` (reporting manager).
- Counts disagree: "Review 6 timesheets" and "Timesheets pending 6" vs 4 timesheets in the queue (plus 1 WFH); "Submitted hours 228.5 h · In those 6 timesheets" equals the sum of the 6 submitted people in the utilisation list, including Divya (already in the queue) but also Vignesh and Farhan who are not in the queue.
- "Oldest first" is not true of the sample (1 day before 2 days). Waiting is shown in calendar days; working days vs calendar days not specified.
- "Approved · Nov 1,128 h · Billable to clients" includes "Internal 30 h", which is not billable. Billability is per project and per assignment (BR-PRJ-001); the dashboard must not show rates or income (matrix L93, `projects.billing.view` only).
- Budget source: "budgeted hours on the project master" maps to `projects.estimated_hours`; the design's Clients page also has a "Warn at" % per project (85 default) that this dashboard does not use (88% is shown as a warning, 65% not).
- Utilisation basis: "submitted only" vs flag 2 (not submitted); approved leave adjustment needs leave data for the team; whether holidays, half days, part-time allocations or project allocation % (an assignment can be 60%) reduce "available" is not specified. Utilisation here is against the whole working week, not against allocation to the PM's projects.
- Time scope: KPIs mix "this week" (pending, submitted) and "Nov" (approved, rejected); no period picker; no project picker when the PM has many projects.
- Date "Tuesday, 1 December 2026" while the Clients page uses 7 Dec 2026 as "now"; Karan Mehta's "last day 4 Dec" is in the future here.
- Accessibility: utilisation bars and the November split are `aria-hidden` with numbers in text (fine); the trend chart has an `aria-label` only (no table alternative); flags are not links to the person or week.
- Not determinable from the file: what "timesheet compliance" (PRJ-005) is beyond the not-submitted flag; refresh rate; empty states (no projects, no team, no pending); what a PM with zero projects sees; whether people managers (mapping row says `people_manager / project_manager`) get the same page.
- Candidate notes (`clients-projects.md` L23-26) list "Team timesheet compliance, hours by project, utilisation, timesheets waiting for approval, approved-hours trend, budget hours vs logged. Approvals link to the Approvals inbox." The design covers all, with "hours by project" only as the November split. Candidate says screens must label sample data (X-32); the HTML has none. X-32 wins.

## Existing code (as of 2026-12-15, branch `security/threat-model`)

Nothing of this page exists: no route (`/team/projects` is absent under `apps/web/app/(app)/team/`, which has only `approvals` and `leave`), no feature folder, no aggregate endpoint. What can be reused:

| Need | Existing | Gap |
|---|---|---|
| The PM's projects | `GET /projects` (`listProjects`; filters `status`, `clientId`, `billable`, `sort`, cursor) in `openapi/src/paths/projects.yaml`, `apps/api/internal/projects/projects.go`. Project scope = a branch-limited `projects.master.view` grant covers projects whose `manager_employee_id` is the caller's employee (IMP-064, projects.go L2-5) | No "my projects as manager" filter param; scope does it implicitly |
| Budget | `projects.estimated_hours` (numeric, nullable; `Project.estimatedHours`) | No warn-at %; no approved-hours-to-date per project |
| Team (8 people) | `GET /projects/{projectId}/assignments` (`onDate` filter), per project | No cross-project "people on my projects" list; one call per project |
| Weekly hours, status per person | `GET /timesheets` (`listTimesheetWeeks`, params `team`, `status`, cursor; returns per week `actualHours`, `estimatedHours`, `entryCount`, `submittedAt`, status) and `GET /timesheets/{weekId}`, `apps/api/internal/timesheets/timesheets.go` L353-379. `team=true` = people the caller manages (reporting line, `app.bound_user_manages_employee`); otherwise needs `timesheets.view` with employee coverage | No project scope: a PM cannot list the weeks of people on their projects unless they are direct reports. Default `project_manager` grants (migration `00009` L2169-2170) are `approvals.decide`, `holidays.view`, `projects.assignments.*`, `projects.master.*`: no `timesheets.view`, no `reports.view`. Matrix "Timesheets V p" is not implemented |
| Hours by project, approved vs awaiting | `GET /reports/timesheet-hours` (`getTimesheetReport`; `from`, `to`, `branchId`, `departmentId`; rows client, project, `approvedHours`, `awaitingHours`, `people`) | Needs `reports.view` + `employees.directory.view` + `timesheets.view` + `projects.master.view` with branch/all scope; no project-scope variant; no weekly series (trend) |
| Approval queue | `GET /approvals/inbox` (`listApprovalInbox`, cursor/limit), `GET /approvals/requests/{requestId}`, decisions on `/approvals/requests/{requestId}/steps/{stepId}/decision` (`decideApprovalStep`); web `/team/approvals` (timesheet week review in `apps/web/features/leave/approvals.tsx`) | Inbox has no type filter; "Waiting n days" and "Oldest first" need the request's age |
| Not submitted / available hours / leave adjustment | Leave and holidays APIs exist (`/team/leave` route) | No computation of available hours or compliance anywhere |
| Shell, header card, KPI strip | `apps/web/components/shell/*`, `apps/web/components/app/kit` | Header-card KPI strip already used by other ported pages |

New work: route (the mapping says `/team/projects`), a PM dashboard read model (utilisation per person per week, compliance, weekly submitted/approved trend, approved hours per project vs `estimated_hours`, monthly split) scoped to projects the caller manages, a project-scope read of timesheet weeks or aggregates (needs an owner decision on X-18 and a permission/scope decision, because the matrix says "V p" and the code has none), and the dashboard screen. Post-MVP per PRD (PRJ-005, SCOPE-003).
