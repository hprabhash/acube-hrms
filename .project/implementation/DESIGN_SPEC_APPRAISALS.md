# Appraisals: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/Appraisals.dc.html`, 2,779 lines), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv`): L10 row 01-09 "Appraisal · self-assessment", route `/appraisal`, primary role employee, roles "All roles", notes `06-modules/employee-portal.md`; L22 row 03-06 "Appraisal cycle (HR)", route `/appraisal`, primary role hr, roles "HR", notes `06-modules/hr.md`; L27 row 05-02 "Team appraisals", route `/appraisal`, primary role "people_manager / project_manager", roles "Managers", notes `06-modules/approvals.md`. Candidate notes: `employee-portal.md` L80-82 ("Self-assessment: goals with 1–5 rating buttons and comments, competencies, an overall score, then submit. The cycle timeline shows the due date."); `approvals.md` L5 (screenshot only); the candidate has no HR appraisal section, so the base `design-2026-12-08/06-modules/hr.md` § "Appraisal cycle (HR)" (L47-54) applies. Policy text: `Handbook.dc.html` L2676-2680 (5.3 "Salary Increases", eligibility, "What if I'm not eligible?").

One file, three role views: `shared:["employee","manager","hr","superadmin"]`, default role employee (L2714). hr and superadmin get the same HR view (`hr = r === "hr" || r === "superadmin"`, L2715). payroll and admin are not in the list; their stored role falls back to the default (employee view).

PRD: PERF-001 "Appraisals. Self-assessment, manager review, calibration and release, with an HR cycle view." (Could, Post-MVP, Proposed, `docs/product/PRD.md` L403), in § 6.21, whose preamble says "In the design but not in Prompt 02's domain list. Kept, not discarded, and proposed for post-MVP pending `BR-SCOPE-001`." (L395). `BR-SCOPE-001` is now Approved (`.project/BUSINESS_RULE_DECISIONS.md` L46): "Help desk, appraisals, learning, announcements, and asset accessories and consumables are post-MVP." So appraisals are deferred: in scope only as post-MVP, with no appraisal business rule recorded (no BR for cycle, eligibility, rating scale, calibration or increment).

Every goal, weight, rating label, competency, stage, date, count, percentage, budget, increment band and name in the design is illustrative, not approved. A build must take each from data or from configurable, versioned provisional defaults with their source, and label sample data (X-32). See "Illustrative constants" at the end.

## Anchors

- Page `.ac-page` L1114; support-view banner L1115; header card `.ig-hcard.ap-head` L1116-1137 (title L1119, description L1120, actions L1122-1127, stage strip `ol.ap-st` "Appraisal stages" L1129-1133, HR tabs `.ac-tabs` "Sections" L1134-1137).
- Employee view L1138-1168: two-column grid `.np21` L1139; "Goals · FY 2026" card L1141-1150 (rating radiogroup L1146, evidence textarea L1147); "Competencies" card and footer L1151-1161 (save note L1157, "Save draft" L1158, submit L1159); side column L1163-1166 ("Your ratings over time" L1164, "Eligibility" L1165).
- Manager view L1169-1466: kit table box (card view empty state L1416, table empty state L1455).
- HR view L1467-1801: Overview pane L1468-1483 (KPI strip L1469, "Cycle progress" L1471-1477, "Managers to nudge" L1478-1481); Departments pane L1484-1781 (kit table, empty states L1731, L1770); Calibration pane L1782-1800 ("Rating distribution" L1783-1791, "Increment guideline" L1792-1799).
- Drawer/modal markup from L1803 (title L1811); record sheet markup L1873 (not used: no `sheetVals` call in the component).
- CSS: `.np21` L824, ≤1100px stack L842; `.rate` L836-839; `.ap-st` stage strip L870-893 (≤900px two columns L893); `.ap-two` L894-895 (≤1000px one column); funnel `.ap-fun`/`.ap-fr` L896-903; `.ap-pend` L904-905; legend L906-908; distribution `.ap-dist` L909-918; increment table `.ap-inc` from L919; generic media queries L162, L204, L364; reduced motion L235, L268.
- Script: `NAVSETS` L2180-2204 (employee "Support & growth › Appraisal" L2184; manager "Team › Team appraisals" badge 3 L2188; hr "People › Appraisal cycle" L2192; payroll and admin none); `toastRun` L2412; `flash` L2425; `TONE` L2430; cells `C` L2438; `hk` L2460; `acts` L2466; `tableVals` L2473-2590 (search on `r.text` L2480, footer "Showing n of N" L2586); `drawerVals` L2600-2625 (modal when ≤ 4 non-heading fields, L2621); `tabsOf` L2701-2704 (360 ms tab loading); data `GOALS` L2706, `COMPS` L2707, `LBL` L2708, `TEAM` L2709, `DEPTS` L2710.
- `class Component` L2711-2775: role, crumbs, title, description L2714-2720; stages `STG`/`LEFT` L2721-2724; rating options L2726; goals and score L2727-2730; competencies L2731; submit state L2732-2736; header actions L2737-2738; manager table L2740-2748; HR tabs L2749-2750; HR KPIs, funnel, nudge L2752-2757; distribution L2758-2759; pool and guideline L2760-2762; departments table L2763-2768; "Your rating" drawer L2770-2772.

## Shared frame

- Header card as in the kit: h1 24/32 600 (L1119), description 13px muted (L1120); action buttons 32px.
- Titles (L2719): employee "Appraisal · FY 2026"; manager "Team appraisals"; hr/superadmin "Appraisal cycle · FY 2026".
- Descriptions (L2720): employee "Self-assessment is open until 15 Dec. Your manager reviews it next, then the Delivery Head gives the final rating."; manager "Review your team's self-assessments and give your rating by 22 Dec."; HR "Started 1 Dec 2026. Increment letters go out by 15 Jan 2027, effective from January payroll."
- Breadcrumbs: employee "Support & growth › Appraisal" (L2714); manager "Team › Team appraisals" (L2717); hr/superadmin "People › Appraisal cycle" (L2718).
- Stage strip (all roles, L2722-2724; CSS L870-893): four equal columns across the card, edge to edge, each with a 4px progress track, a 28px numbered node ("✓" when done), title, sub-line, calendar date "By {date}" and a state pill.

| # | Title | Sub-line | Due |
|---|---|---|---|
| 1 | "Self-review" | "Employees rate their own goals" | "By 15 Dec" |
| 2 | "Manager review" | "Reporting managers add their rating" | "By 22 Dec" |
| 3 | "Final rating" | "Delivery Heads calibrate and sign off" | "By 31 Dec" |
| 4 | "Increment letter" | "HR issues revised salary letters" | "By 15 Jan" |

  - Current stage: employee 1 (stage 2 after submitting), manager 2, HR 1. Done stages: green node, pill "Done", full track. Current: primary node with halo, `aria-current="step"`, pill from `LEFT` ("7 days left", "14 days left", "23 days left", "38 days left"), primary track. Later: pill "Not started".
  - Track fill: employee current stage 55% (100% after submit); manager 40%; HR the stage's own figure (61, 18, 0, 0).
- Support view (superadmin, other tenant): banner "Support view · {company}" / "You're seeing this company's data as Super admin. Every action is recorded in their audit log." with "Exit support view" (L1115).

## Employee view: self-assessment (L1138-1168, L2725-2737)

- Header action: "Previous reviews" (file icon) → flash "FY 2025 review" / "Final rating 4.2 · increment 12% · letter in Documents." No previous-review screen.
- Layout: left column (1.6fr) with two cards, right column (1fr) with two cards.

### "Goals · FY 2026" card (L1141-1150)

- Head: title "Goals · FY 2026"; sub "Rate each goal from 1 (not met) to 5 (far exceeded). Weightage adds up to 100%."; pill "Score {selfScore}" where the score is Σ(rating × weight ÷ 100), two decimals, "/ 5" (sample default "3.95 / 5").
- One row per goal: title 13px/600; KPI line 12px muted; weight "{w}%" right; radiogroup "Self rating for {goal}" of five 30px buttons "1"…"5" (tooltip = label), selected one primary; label beside it from `LBL`: 1 "Not met", 2 "Partly met", 3 "Met", 4 "Exceeded", 5 "Far exceeded"; textarea (2 rows, resizable) placeholder "Evidence: what you delivered, numbers, feedback", disabled after submit.

| Goal | KPI line | Weight | Preset rating |
|---|---|---|---|
| Ship the payments module for POS Modernisation | Live in 40 stores by Sep · zero P1 incidents | 35% | 4 |
| Cut claims API latency | p95 under 300 ms (was 820 ms) | 25% | 5 |
| Mentor two engineers in the frontend guild | Both independently own a feature | 20% | 4 |
| Improve test coverage on owned services | From 54% to 75% line coverage | 20% | 3 |

### "Competencies" card (L1151-1161)

- Head "Competencies"; sub "How you worked, not just what you delivered."
- Rows (radiogroup aria-label = name, same 1-5 buttons, no label text, no comment): "Ownership" (preset 4), "Collaboration" (4), "Communication" (3), "Quality & craft" (4), "Learning & growth" (4). Competencies do not count in the score.
- Footer (surface-2): note "Draft saved automatically 2 minutes ago." → after submit "Submitted today. Karthik Raman will review by 22 Dec."; ghost "Save draft" → flash "Draft saved" / "You can come back and finish it until 15 Dec."; primary "Submit to Karthik Raman" (→ "Submitted to Karthik" once submitted). Both disabled after submit.
- Submit: toast loading "Submitting self-assessment…", success "Self-assessment submitted" / "Karthik Raman has been notified. You'll see his rating after the Delivery Head review." No confirmation step.
- Validation: none. Every goal and competency is preset, evidence comments are optional, nothing checks that weights total 100%, and there is no overall comment, attachment or goal editing. After submit the textareas and buttons lock, but the rating buttons still render (their handler ignores clicks, L2726).

### Side cards (L1164-1165)

- "Your ratings over time": bar chart (role img, aria "Final ratings: 3.6, 4.0, 4.2") FY 2023 3.6, FY 2024 4.0, FY 2025 4.2 (latest solid, others hatched); note "Final ratings out of 5, after the Delivery Head review." Static markup.
- "Eligibility": three ticked lines "You've completed 6 months by December, so you're in this cycle.", "Salary not revised in the last 6 months.", "Assessment period: January to December 2026. Revised salary applies from January."; link "Read 5.3 Salary Increases" (Handbook). Static; no "not eligible" state drawn.

## Manager view: "Team appraisals" (L1169-1466, L2740-2748)

- Header action: "Remind pending" (mail) → flash "Reminder sent to 2 people" / "Meena Krishnan and Kavya Iyer." (fixed names).
- Table "Team reviews", min width 900px, no grouping, not selectable. Toolbar: search (placeholder "Search team"); "Filter" with one field "Self-review" (Submitted, In progress, Not started, Not eligible); "Sort"; status segment "To review" (default; rows Submitted and not yet rated by you) and "All"; table/card toggle.
- Columns (L2744):

| Column | Width | Cell |
|---|---|---|
| Employee | `minmax(220px,1.6fr)` | person: avatar, name, designation |
| Self-review | 130px | badge: Submitted ok, Not eligible neutral, otherwise warn |
| Self score | 100px, right | two decimals or "—" |
| Your rating | 110px, right | one decimal or "—" |
| Status | 140px | badge "Rated" ok, "Needs your rating" warn, "Waiting" neutral, "—" neutral (Not eligible) |
| (none) | 90px | "Rate" or "Edit" (aria "Rate {name}") on Submitted rows only |

- Rows (L2709): Divya Natarajan, Senior Software Engineer, Submitted, 4.15; Arjun Mehta, Software Engineer, Submitted, 3.80; Meena Krishnan, Software Engineer, In progress; Farhan Ahmed, QA Engineer, Submitted, 3.60; Kavya Iyer, Software Engineer, Not started; Rahul Menon, Associate Engineer, Not eligible.
- Footer "Showing {n} of {N}"; empty state "Nothing matches" / "Try a different filter or search."
- No view of the employee's goals, evidence or competency ratings is reachable from the table: "Rate" opens the rating form directly; no record sheet.

### Form "Your rating" (L2770-2772)

- Three fields → centred modal (≤ 4 fields rule, L2621). Title "Your rating"; sub "Shared with the employee after the final review"; save "Save rating".
  1. "Overall rating" * segmented "1" "2" "3" "4" "5"; preset "4".
  2. "Comments for the employee" * multi-line.
  3. "Recommend for promotion" switch, preset off.
- Validation after a submit attempt only: "Overall rating is required.", "Comments for the employee is required." Nothing else.
- Toast: loading "Saving rating…", success "Rating saved" / "Goes to the Delivery Head for the final rating." The row then shows the rating and "Rated"; the button becomes "Edit" (which reopens the form with the preset, not the saved values). Per-goal or per-competency manager ratings are not drawn: one overall number only.

## HR view: "Appraisal cycle · FY 2026" (hr, superadmin; L1467-1801, L2749-2768)

- Header actions (L2738): "Send reminders" (mail) → toast "Sending reminders…" → "Reminders sent to 83 people" / "Self-reviews not yet submitted."; "Export ratings" (download, primary) → toast "Exporting…" → "Appraisal_FY2026.xlsx is ready" with "Download".
- Tabs in the header card (L2750): "Overview" (chart icon, default), "Departments" (grid, count "6"), "Calibration & increments" (sliders). 360 ms loading state on switch.

### Overview (L1468-1483, L2754-2757)

KPI strip (L2754):

| Label | Value | Sub-text | Tone |
|---|---|---|---|
| Eligible | "214" | "6+ months by Dec · not revised in 6 months" | pri |
| Self-reviews | "61%" | "131 submitted · due 15 Dec" (warning colour) | warn |
| Manager reviews | "18%" | "38 done · due 22 Dec" | info |
| Days to letters | "38" | "Increment letters by 15 Jan" | neu |

- "Cycle progress" / "214 eligible · each stage starts when the one before closes": four rows, numbered tile, title, "{n} of 214 · {pct}%", 8px bar, due line: "Self-review submitted" 131 "Closes 15 Dec · 83 people to go" (warning colour); "Manager rated" 38 "Opens fully 16 Dec · due 22 Dec"; "Final rating" 0 "Delivery Heads · 23 – 31 Dec"; "Letter issued" 0 "HR · 2 – 15 Jan".
- "Managers to nudge" / "Most self-reviews still waiting on their team", button "Remind all" → toast "Sending reminders…" → "Reminders sent to 5 managers" / "With the list of people in their team who haven't submitted." List: avatar, name, "{department} · {n} reports", pending count (error colour ≥ 8, warning ≥ 5) with "pending", button "Remind" → flash "Reminder sent to {first name}" / "{n} people in their team haven't submitted." Rows: Karthik Raman (Platform Engineering · 18 reports, 11), Anitha Joseph (Delivery · 24 reports, 9), Deepak Varma (Sales & Delivery · 15 reports, 8), Vikram Iyer (Product Engineering · 12 reports, 6), Priya Venkatesh (People & Finance · 9 reports, 3).

### Departments (L1484-1781, L2763-2768)

- Table "Departments", min width 980px, no grouping, no card view, search "Search departments", no filters or segment.

| Column | Width | Cell |
|---|---|---|
| Department | `minmax(220px,1.5fr)` | initials tile, name, sub "{eligible − submitted} self-reviews to go" |
| Eligible | 90px, right | number |
| Self-reviews | `minmax(170px,1.2fr)` | meter "{n} of {eligible}", "{pct}%"; warning when below 50% |
| Manager reviews | `minmax(170px,1.2fr)` | meter, fill `--c3` |
| Status | `minmax(130px,.8fr)` | "Behind" warn "Below half done", or "On track" ok "Due 15 Dec" |
| (none) | 92px, right | "Remind" → flash "Reminder sent" / "{department} · {n} people" |

- Rows (eligible / self / manager): Platform Engineering 42/31/9; Product Engineering 56/37/12; Quality Engineering 28/19/6; Design 14/11/4; People & Finance 22/13/5; Sales & Delivery 52/20/3 (Behind). Sum 214/131/39 (the KPI says 38).

### Calibration & increments (L1782-1800, L2758-2762)

- "Rating distribution" / "Last year's final ratings against the calibration guideline"; legend "FY 2025" (solid) and "Guideline" (dashed). Five columns (rating, label, FY 2025 % vs guideline %): 1 Not met 1.6/2; 2 Partly met 8.1/10; 3 Met 41.1/45; 4 Exceeded 25.3/20; 5 Far exceeded 13.4/10 (value shown rounded). Note "Ratings of 3 sit close to the guideline. There were more 4s than planned last year: 25% against 20%." No current-cycle distribution, no per-person calibration list, no rating change or sign-off action.
- "Increment guideline" / "Applied to the January payroll · budget ₹1.42 Cr", button "Edit" → flash "Guideline is locked" / "Finance approved it on 28 Nov. Ask Lakshmi Sundaram to unlock." Table head "Rating", "Increment", "People · FY 2025", "Share of budget":

| Rating | Increment | People · FY 2025 | Share of budget |
|---|---|---|---|
| 5 Far exceeded | 14 – 18% | 32 | 24% |
| 4 Exceeded | 10 – 13% | 71 | 38% |
| 3 Met | 6 – 9% | 88 | 34% |
| 2 Partly met | 0 – 4% | 19 | 4% |
| 1 Not met | No increment | 4 | 0% |

- Budget strip: "Budget pool" "₹1.42 Cr"; "Average increment" "8.6%"; "Promotions budgeted" "18" (static markup).

## Lifecycle and rules applied by the script

- Cycle stages: Self-review → Manager review → Final rating → Increment letter, each with a fixed due date; HR copy says "each stage starts when the one before closes", but the funnel says manager rating "Opens fully 16 Dec" while 38 are already done. Nothing advances the cycle; there is no create-cycle, open, close, extend or release action.
- Employee: draft (auto-saved) → submitted (locked). No reopen or send-back.
- Manager: Submitted rows → "Needs your rating" → "Rated" (editable). Rows "In progress"/"Not started" show "Waiting"; "Not eligible" shows "—".
- Final rating ("Delivery Heads calibrate and sign off") and the increment letter have no screen or actor in this file: there is no Delivery Head role view, no letter generation and no link to salary revisions or payroll.
- Visibility: the manager's rating is "Shared with the employee after the final review"; the employee toast says "You'll see his rating after the Delivery Head review". No employee view of manager or final ratings for the current cycle is drawn.
- Eligibility (stated, not computed): 6 months' service by December and no salary revision in the last 6 months (Eligibility card; KPI sub-text; handbook L2679).

## Responsive behaviour

- Employee grid `.np21` two columns (1.6fr / 1fr), one column at ≤1100px (L842).
- Stage strip four columns, two columns at ≤900px (L893).
- HR panes `.ap-two` two columns, one column at ≤1000px (L895). Distribution chart fixed height 230px, five columns.
- Tables keep min widths (manager 900px, departments 980px) and scroll sideways; manager table has a card view, departments none (`noCards`).
- ≤900px: app shell stacks, tabs sticky top 68px (L204); ≤720px toolbar search full width (L162). Reduced motion disables animation (L235, L268).

## Illustrative constants (not approved)

- Rating scale 1-5 with labels "Not met", "Partly met", "Met", "Exceeded", "Far exceeded"; goal weights 35/25/20/20; five competencies; score = weighted mean of goal ratings.
- Cycle FY 2026: start 1 Dec 2026; due dates 15 Dec, 22 Dec, 31 Dec, 15 Jan; "Delivery Heads · 23 – 31 Dec"; "HR · 2 – 15 Jan"; days-left pills; assessment period January to December; revised salary from January payroll.
- Eligibility: 6 months by December; no revision in 6 months (also handbook 5.3).
- Counts: 214 eligible, 131 self-reviews (61%), 38 manager reviews (18%), 83 pending, 38 days to letters; department figures; nav badge 3 for managers.
- Calibration: FY 2025 distribution and guideline percentages; increment bands 14-18%, 10-13%, 6-9%, 0-4%, none; budget ₹1.42 Cr; average 8.6%; 18 promotions; "Finance approved it on 28 Nov".
- Employee history 3.6 / 4.0 / 4.2; "Final rating 4.2 · increment 12%".
- People: Divya Natarajan, Karthik Raman (manager), Arjun Mehta, Meena Krishnan, Farhan Ahmed, Kavya Iyer, Rahul Menon, Anitha Joseph, Deepak Varma, Vikram Iyer, Priya Venkatesh, Lakshmi Sundaram: fictional sample data. File name "Appraisal_FY2026.xlsx".

## Inconsistencies and open questions

- Scope: PERF-001 is Could / Post-MVP, and BR-SCOPE-001 (Approved, L46) puts appraisals post-MVP. No business rule exists for the cycle, eligibility, rating scale, weights, competencies, calibration guideline or increment bands; all would need owner decisions before a build.
- Roles: the permission matrix (`docs/product/ROLE_PERMISSION_MATRIX.md`) has no appraisal row and no "Delivery Head" role (roles L32-41). The design gives the final rating to "Delivery Heads" (handbook: "the Delivery Head or Project Manager gives the final ratings", L2678), but no view or role is drawn for them. Mapping row 05-02 names "people_manager / project_manager"; the script has one "manager" role and rates the reporting line ("Reporting managers add their rating"), so whether project managers rate non-reports is open.
- Superadmin: shares the HR view, including ratings export and increment budget; the matrix says platform administrators have no access to tenant HR data (L28) and org_admin does not get people data. Candidate security wins.
- Salary data: the HR Calibration tab shows the budget pool, increment bands and average increment; the matrix restricts salary to payroll (principle 7, L18; "Salary structures" row L99; "Salary data in reports" L108; PRD RPT-003). Payroll has no appraisal view at all, although increments "go out … effective from January payroll". Who sees and edits the guideline (the flash names Finance) is not specified.
- PRD vs design: PERF-001 says "calibration and release"; the design has no calibration action (only last year's distribution) and no release or letter step. Base `hr.md` L49 lists five stages (Goal setting → Self-review → Manager review → Calibration → Released) with states Done / In progress / Upcoming; the export has four (no goal setting; "Final rating", "Increment letter") with "Not started". `hr.md` L51 puts the distribution and an "Edit guide" on Overview; the export moves them to "Calibration & increments" and adds "Managers to nudge".
- Goal setting: goals and weights appear preset; who sets them, when, and whether the employee can edit them is not drawn. Weights "add up to 100%" is stated, not checked.
- Manager review: one overall rating plus comments and a promotion flag; the manager cannot see the employee's evidence or competency ratings from the table, cannot rate per goal, cannot send back, and "Edit" reopens with the preset, not the saved values. "Remind pending" names fixed people.
- Self-assessment: no validation; ratings stay clickable-looking after submit; "Draft saved automatically" has no autosave behaviour; no withdraw.
- Data mismatches: department manager reviews sum to 39, the KPI and funnel say 38; HR stage strip shows stage 1 current at 61% while the funnel says manager rating has 38 done; the manager nav badge 3 matches the three "Needs your rating" rows, but is fixed, not computed.
- Search: `tableVals` matches `r.text` (L2480) and neither table sets `text`, so any search query empties both tables in the prototype; a build should search names.
- Not determinable from the file: cycle setup; probation or notice-period exclusions; employees changing manager mid-cycle; rating visibility and acknowledgement; appeals; promotion workflow; how the final rating links to a salary revision; letter generation and where letters are stored ("letter in Documents"); audit trail; notifications.

## Build notes

- People and reporting lines: `employees` (`db/migrations/00005_people.sql` L7) and `employee_positions.reporting_manager_id` (L48, index L60) give the manager's team; `departments` and `designations` (`00003_organization.sql` L20, L37) give the department roll-up. Served through `openapi/src/paths/people.yaml` and `organization.yaml`.
- Salary revisions (the end of the cycle): `employee_salaries` and `employee_salary_lines`, insert-only, "a later one supersedes it" (`00029_payroll_setup.sql` L7-8, L125, L140, L154; L200 "records revisions for others, never for themselves"); API `listEmployeeSalaries`, `createEmployeeSalary` (`payroll.yaml` L450, L470; example reason "Annual revision" L163, L491), `listMySalary` L508; back-dated revisions produce arrears (`00036_payroll_arrears.sql`). An increment would be recorded as such a revision by payroll; no appraisal link exists.
- Approvals: generic `approval_requests`/`approval_steps` (`00006_approvals_projects.sql` L6-40; `request_type` dotted slug L9, one pending per subject L20) with `listApprovalInbox`, `getApprovalRequest`, `decideApprovalStep` (`approvals.yaml` L85, L124, L162). Could carry a "final rating sign-off" step, but the multi-stage, per-person rating flow does not fit it alone.
- Reports/export: `reports.yaml` and `00028_reports.sql` exist; no appraisal report.
- Notifications/reminders: notification tables in `00007_notifications_audit.sql`; no appraisal templates.
- New API and tables needed (none exist; grep for "apprais", "goal", "rating" in `db/migrations` and `openapi/src/paths` finds nothing relevant): appraisal cycles (period, stage dates, state, eligibility snapshot); participants per cycle (employee, reviewer, eligibility, status); goals with weights and self/manager ratings and evidence; competency catalogue and ratings; manager overall rating, comments, promotion flag; final (calibrated) rating with signer; increment guideline (bands, budget, approval/lock) under salary-data permissions; letter generation linked to an employee document and a salary revision; new permissions (e.g. self, team, cycle admin, calibration) added to the matrix; endpoints for my appraisal, team appraisals, cycle overview/departments, reminders and export.
