# Clients and projects: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/Clients.dc.html`, 2,683 lines), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv`): row 12-01 "Clients & projects (master data)" and row 12-02 "Employee project assignments" (state `{"tab": "asg"}`), both on `/projects/master`, role `it_admin`, audience "Admin, PM", notes `06-modules/clients-projects.md` (present only in the base `docs/reference/design-2026-12-08/06-modules/`, L12-16, L18-21, L33-35). Related: row 12-03 My projects (`MyProjects.dc.html`, `/me/projects`) and 12-05 Resource planner (`Resources.dc.html`, `/team/resources`) share the project and people sample data. Requirements: PRD PRJ-001 (clients: "name, industry, address, phone, primary contact"), PRJ-002 (projects: "code, name, client, project manager, billable flag, dates, estimated hours, status, description. Nothing else."), PRJ-003 (assignments: "role, allocation percentage and dates, and end assignments"), PRJ-007 (billable per project and per assignment; rates only with `projects.billing.*`), SCOPE-001 (no task management). Permission matrix (`docs/product/ROLE_PERMISSION_MATRIX.md` L91-92): Clients and projects master — project_manager "V C E p (own) / V a", hr "V", it_admin "V C E a"; Assignments — employee "V o", people_manager "V t", project_manager "V C E p", hr "V a", it_admin "V C E a". Inventory (`DESIGN_2026-12-12_INVENTORY.md` L53): "Clients, Resources | `/projects`, `/projects/[id]` | Partly | Clients live inside projects; no client directory page".

One file holds two views chosen by role (`shared:["admin","manager","superadmin"]`, default `admin`, L2547): admin (also superadmin; `canEdit`) and manager (`isPM`, read-only plus "Request assignment change", L2548). Both have the same three header tabs: "Projects" (default), "Clients", "Assignments".

Every client, contact, address, phone, project, code, date, budget, hour, allocation and person in the design is illustrative. Project statuses in the design ("Active", "Planned", "On hold", "Completed") differ from the owner-approved values (`active`, `on_hold`, `closed`, 2026-12-05, `.project/BUSINESS_RULE_DECISIONS.md` L111); the budget warning default (85%) and allocation steps (25/50/75/100%) are not decided. A build must take each from data or from configurable, versioned provisional defaults with their source, and label sample data (X-32). See "Illustrative constants" at the end.

## Anchors

- Page `.ac-page` L1002; support-view banner L1003; width override L1004 (admin full width, `.cl-pm` capped at 1280px).
- Admin branch `notPM` L1005-1318: header (not a card) L1006-1017 (h1 L1008, subtitle L1009, actions L1011-1016); header tabs `.ac-tabs` L1018-1020; table section `.ac-edge.ac-flush` L1021-1318: toolbar L1023-1050 (search L1025, Filter L1026-1028, Sort L1029-1031, Group L1032-1034, status segment L1036-1042, table/card toggle L1043-1048); filter chips L1051-1063; header row L1065-1075; popovers L1075-1105; selection bar L1106-1127 (unused: no table is selectable); card view L1128-1270 (project/client/assignment card `.pcard` L1157-1203, empty state L1268); table rows L1271-1310 (group header L1275-1282, cell types L1287-1302, empty state L1307); footer L1311-1317.
- Manager branch `isPM` L1319-1632: header card `.ig-hcard.hk-head` L1319-1334 (h1 L1322, subtitle L1323, actions L1325-1330, tabs L1332-1334); table box `.tbox` L1335-1632 (same parts as above; empty states L1582, L1621; footer L1625-1631).
- Form drawer L1636-1700 (step tabs L1647-1651, body L1652-1692, footer L1693-1697). Record sheet L1701-1856 (head L1705-1726, sections L1727-1844, footer actions L1845-1849, previous/next nav L1850-1856).
- CSS: card grid `.tcards` L315, L383-386, L491-493; sticky table footer `.ac-edge .tfoot` L352-364; project card `.pcard` L456-460; `.tspark` L495-496; `.ttime` L497; `.dw-head` L501-504; compact drawer `.dw-compact` L510-523; `.tent-lead` L525; `.tmeter` L528-529; `.tavs` L530-533; media queries L162, L204, L326, L341, L364, L385-386, L492-493; reduced motion L235.
- Script: `TONE` L2261-2262; cells `C` L2269-2290 (`ent`, `meter`, `avatars`, `spark`, `timeline` L2280-2285); `acts` L2297-2303; `tableVals` L2304-2430 (sort L2363-2368, card model `pcVals` L2369-2379, footer "Showing n of N" L2417, kit bulk "Export selected"/"Copy names" L2427-2428); `drawerVals` L2431-2466 (required message L2437, modal rule L2452, widths L2457); `sheetVals` L2467-2482; `alertSec` L2508; `chartSec` L2509-2514; `kvSec` L2529; `openDrawer` L2530 (closes an open sheet); `tabsOf` L2532-2540 (defined twice); icons `IC` L2541; `isoD` L2543.
- `class Component` L2544-2679: role, crumbs L2547-2548; tabs L2549; header actions L2550-2551; status tones L2552; projects data `PJ` L2554-2556, table L2557-2575, sheet L2576-2590; clients data `CL` L2592, `HRS` L2593, table L2594-2602; assignments data `AS` L2604-2607, table L2608-2621; drawers L2623-2676 (project L2624-2647, client L2648-2661, assign L2662-2675).

## Shared frame

- Admin: h1 "Clients & projects" (24/32, 600, L1008); subtitle "Projects exist to organise timesheets: who can log time where, for how long, and against what budget." (L1009). Header is plain (no card), tabs sit below it, and the table is edge-to-edge (`.ac-edge.ac-flush`, page max-width none) with a sticky footer. Breadcrumbs "Masters › Clients & projects" (L2547); sidebar item "Clients & projects" (admin and superadmin "Masters").
- Manager: header card with h1 "Projects" (L1322) and subtitle "Projects you manage or staff, with timelines, budgets and who's assigned. Ask an admin to change assignments." (L1323); tabs inside the card; table in a boxed card (page capped at 1280px). Breadcrumbs "Team › Projects" (L2548); sidebar "Team › Projects" (L1268 in the PM file). No KPI strip in either view.
- Header actions (L2550-2551): admin, primary with plus icon, by tab: "New project" (opens project form preset Status "Active", Billing "Billable", notify on), "Add client", "Assign people". Manager, every tab: "Request assignment change" (ghost, send icon) opens the assign form in request mode.
- Header tabs (L2549): "Projects" (brief icon) count "6", "Clients" (org) "4", "Assignments" (users) "12" (literal counts). Switching shows a 360ms loading state (L2540). All three tables share one state key (`t`), so search, segment, filters, sort and view carry across tabs.
- Project status tones (L2552): Active ok; On hold warn; Completed neu; Planned info. Badges 22px, 4px radius, 12px/600, 6px dot.
- Kit table chrome as in other pages: search 250px; "Filter" (fields with value counts, chips "{Field} is {value}" with is/is not flip, "Clear all"); "Sort" (any non-button column; numeric, "d Mon yyyy" date or text; ↑/↓, clear); "Group" ("No grouping" plus each filter field, collapsible groups with counts); status segment `aria-label="Status"` with counts; table/card toggle remembered per table key; footer "Showing {n} of {N}" with previous (disabled) / next page buttons; empty state "Nothing matches" / "Try a different filter or search." No "no records yet" empty state is drawn. No table is selectable, so there are no bulk actions.

## Projects tab (L2553-2590)

### Table "Projects" (L2557-2575)

- Min width 1000px. Search placeholder "Search projects or clients" (matches every data field). Segment "All", "Active", "Planned", "On hold", "Completed" (sample 6 / 3 / 1 / 1 / 1). Filters (both views): "Project manager" (user icon: Karthik Raman, Anitha Joseph, Priya Venkatesh) and "Client" (org icon: Kaveri Retail, Meridian Health, Tessaract Insurance, Orbis Freight, ACUBE Internal); Group by either.
- Columns:
  1. Project `minmax(200px,1.7fr)`: 34px tile with the code in monospace (tone info when Active, else status tone), name (600), client (12px muted).
  2. Manager `minmax(140px,1fr)`: 30px avatar, name linking to the profile.
  3. Timeline `minmax(180px,1.4fr)`: start and end dates (12px fg-2) over a 6px track filled to elapsed %, a "now" marker when 0 < % < 100, and a sub-line. Fill: completed `--border-strong`, On hold warning, else `--c2`. Sub (L2570-2571, today fixed at 7 Dec 2026): completed or past → "Ended {end}"; not started → "Starts in {n} months" (n ≥ 1); ≤ 31 days → "{n} days left" (warning); else "About a month left" or "{n} months left".
  4. Hours vs budget `minmax(150px,1.2fr)`: meter "{pct}%" with "{approved} / {budget} h" (Indian grouping); warning 85–100%, error > 100%; no budget → text "{h} h logged" / "No budget set".
  5. Team 112px: up to 4 overlapping 26px avatars and "+{n}"; none → "Not staffed".
  6. Status 104px badge.
  7. Action 64px "Open" (aria "Open {name}") opens the record sheet.
- Rows (`PJ`, L2554-2556), code · name · client · manager · start – end · status · approved / budget h · team:

| Code | Project | Client | Manager | Dates | Status | Hours | Team |
|---|---|---|---|---|---|---|---|
| KRT | POS Modernisation | Kaveri Retail | Karthik Raman | 1 Apr 2026 – 31 Mar 2027 | Active | 3,120 / 4,800 (65%) | 9 |
| MHC | Claims Portal | Meridian Health | Anitha Joseph | 15 Jun 2026 – 15 Jan 2027 | Active | 1,410 / 1,600 (88%, warning) | 5 |
| TSI | Policy Admin Revamp | Tessaract Insurance | Anitha Joseph | 1 Feb 2027 – 31 Jan 2028 | Planned | 0 / 6,200 (0%) | 0 |
| ORB | Route Optimiser | Orbis Freight | Karthik Raman | 1 Mar 2026 – 27 Nov 2026 | Completed | 2,050 / 2,000 (103%, error) | 0 |
| KRW | Warehouse App | Kaveri Retail | Karthik Raman | 1 Oct 2026 – 31 Dec 2026 | On hold | 320 / 1,200 (27%) | 2 |
| INT | Training & L&D | ACUBE Internal | Priya Venkatesh | 1 Jan 2026 – 31 Dec 2026 | Active | 640, no budget | 48 |

- Timeline sub-lines at 7 Dec 2026: KRT "4 months left"; MHC "About a month left"; TSI "Starts in 2 months"; ORB "Ended 27 Nov 2026"; KRW and INT "24 days left" (warning).
- The avatars are always the first names of one fixed list (Karthik Raman, Divya Natarajan, Arjun Subramanian, Vignesh Murugan, …), not the project's people.

### Project card (card view, L2562-2568)

- Head: code tile, name, client, status pill, kebab menu. Body: progress "Hours vs budget" "{approved} / {budget} h" with note "{n}% over budget" (over), "{n}% left" (≥ 85%) or none; no budget → "Hours logged" "{h} h" note "No budget set". Meta: "Project manager" {name}; "Ends" / "Starts" (Planned) / "Ended" (Completed) {date}. Foot: avatars (people count label "{n} people"), "No one assigned" when 0, primary "Open".
- Kebab, admin (L2567): "Edit project" (opens the edit form); "Assign people" (assign form preset to the project); "View hours" (sheet on the Hours tab); "Copy Jira key" → toast "Copied {code}" / "Paste it into timesheet entries."; separator; "Put on hold" → toast "{name} put on hold" / "People can't log time until it's reactivated."; "Archive project" (danger) → toast "{name} archived" / "It no longer appears in timesheets.". None of these menu actions changes data.
- Kebab, manager (L2568): "View details", "View hours".
- The table view has only "Open": edit, assign, hold and archive are reachable from the card menu and the sheet only.

### Project record sheet (L2576-2590)

- Right-hand sheet (480px); actions in a footer bar (`footActions`), so there is no previous/next navigation. Head: 36px icon tile (brief), title = name, status badge (tone), meta "{client} • {manager} • [{start} – {end} chip]".
- Actions: admin "Assign people" (users icon) and "Edit" (pencil); manager "Hours report" (chart icon, link to Reports).
- Tabs "Overview", "Hours", "Team" (count = team size).
- Overview:
  - Alert (warning) when a budget exists, pct ≥ 85 and not Completed: "Budget nearly used" / "{pct}% of {budget} budgeted hours is used, with the project ending {end}." with button "Raise budget" (opens the edit form; shown to the manager too).
  - Alert (error) when Completed and pct > 100: "Finished over budget" / "Closed at {pct}% of budgeted hours. Timesheets can no longer be logged here."
  - "About": "Description" (per project, e.g. KRT "Replace the in-store billing system across 140 Kaveri stores with a cloud POS and offline sync."; MHC "Self-service claims submission and tracking portal for Meridian's insured members."; TSI "Rebuild the policy administration system on a modern stack, starting with motor policies."; ORB "Optimise daily delivery routes for 600 trucks using traffic and order data."; KRW "Handheld app for warehouse picking, packing and stock counts."; INT "Time spent on internal training, certifications and learning."); "Estimated effort" "{n} hours" or "Not estimated".
  - "Project": "Client"; "Project manager"; "Jira key" {code} (monospace, sub "typed reference only"); "Billing" "Non-billable" for ACUBE Internal, else "Billable".
  - "Budget": "Budgeted" "{n} h" / "Not set"; "Approved to date" "{h} h" with sub "{pct}%"; "Remaining" max(0, budget − approved) "h" or "—".
- Hours: chart "Approved hours, last 12 weeks" (12 bars, last solid, earlier hatched; legend "Approved"; ticks "8 Sep", "13 Oct", "10 Nov", "This week"; bar tips "{week} · {n} h", weeks 8 Sep to 24 Nov; values synthesised from approved hours, all 0 when Planned); "Last week": "Submitted" round(last × 1.05) h, "Approved" last h, "Pending" round(last × 0.05) h.
- Team: "People" rows (name, role, allocation sub): Karthik Raman "Project manager"; Divya Natarajan "Developer" "60%"; Arjun Subramanian "Developer" "100%"; Vignesh Murugan "Tech lead" "100%", cut to min(4, team + 1) rows; empty → "No one assigned" "—". Button "Assign" (admin only) opens the assign form.

## Clients tab (L2591-2602)

- Table "Clients", min width 960px, search "Search clients"; no segment and no filters (so no Filter or Group), Sort and card view only.
- Columns: Client `minmax(220px,1.7fr)` (34px initials tile, tones cycle info/ok/warn/neu; name; "{industry} · {city}"); Primary contact `minmax(190px,1.4fr)` (name; "{role} · {phone}"); Projects `minmax(150px,1fr)` ("{n} active project" / "{n} active projects", or "No active projects" muted; sub the project names, e.g. "POS Modernisation, Warehouse App", "Policy Admin Revamp · planned", "Route Optimiser · completed"); Approved hours · Jun–Nov `minmax(210px,1.5fr)` (6-bar sparkline Jun to Nov, last bar solid; total "{n} h" or "No hours yet"; sub "▲ {n}% vs Oct" success, "▼ {n}% vs Oct" error, "Flat vs Oct", or "Starts Feb 2027"); action 80px "View" (aria "View projects for {client}") switches to Projects with the search set to the client name.
- Rows (`CL`, `HRS`, L2592-2593):

| Client | Industry · city | Active projects | Contact | Address | Phone | Jun–Nov hours |
|---|---|---|---|---|---|---|
| Kaveri Retail | Retail · Chennai | 2 | Sunita Rao, IT Director | 14 Cathedral Road, Gopalapuram, Chennai 600086 | +91 44 2811 4500 | 640, 690, 720, 760, 812, 780 = 4,402 h, ▼ 4% |
| Meridian Health | Healthcare · Hyderabad | 1 | Dr. Arvind Menon, CTO | Plot 22, HITEC City, Hyderabad 500081 | +91 40 6612 3300 | 120 … 250 = 1,450 h, ▼ 17% |
| Tessaract Insurance | Insurance · Mumbai | 1 | Neha Kulkarni, VP Technology | Level 9, One BKC, Mumbai 400051 | +91 22 4977 1800 | 0, "Starts Feb 2027" |
| Orbis Freight | Logistics · Bengaluru | 0 | Rahul Shetty, Head of Ops | 88 Outer Ring Road, Bellandur, Bengaluru 560103 | +91 80 4719 2200 | 310 … 120 = 1,630 h, ▼ 54% |

- Client card (L2596-2600): status "{n} project(s)" (info) or "No projects" (neutral); meta "Primary contact", "Role", "Phone", "Address" (full width); primary "View projects"; admin secondary "Edit". Admin kebab: "New project for client" (project form preset client, Status "Planned", Billing "Billable"); "Edit client"; "Call {surname}" → toast "Calling {phone}" / {contact}; separator; "Archive client" (danger) → toast "{client} archived" / "Its projects stay in reports.". Manager: no menu, no Edit.
- "ACUBE Internal" appears as a client of INT and in the forms, but not in the Clients table.

## Assignments tab (L2603-2621)

- Table "Assignments", min width 1060px, search "Search people or projects"; segment "All", "Current", "Ending in 30 days" (sample 12 / 11 / 4; an ended assignment counts only under "Ending in 30 days", an ending one under both); no filters; Sort and card view.
- Columns: Person `minmax(210px,1.5fr)` (avatar, name, role on project); Project `minmax(200px,1.5fr)` (code tile, name, client); Allocation 130px (meter "{n}%" with sub "Full time" at ≥ 100, "Not allocated" at 0 (warning), else "{round(n × 0.4)} h / week"; "—" when no figure); Assignment period `minmax(220px,1.6fr)` (timeline; sub "Ended · time can't be logged", "{n} days left" (≤ 30, warning), "About a month left" (< 60), "{n} months left"); Status 120px ("Ended" neutral, "Ending soon" warning, "Current" ok); action 80px: ended → "Reassign" (aria "Reassign {person}", both roles); else admin "Change" (aria "Change {person} on {project}"), manager nothing.
- Rows (`AS`, L2604-2607): Divya Natarajan POS Modernisation Developer 60% 1 Apr 2026 – 31 Mar 2027; Divya Natarajan Claims Portal Developer 30% 15 Jun 2026 – 15 Jan 2027; Arjun Subramanian POS Modernisation Developer 100%; Meena Krishnan Claims Portal QA lead 100%; Vignesh Murugan POS Modernisation Tech lead 100%; Sneha Pillai Claims Portal Frontend 100%; Farhan Ahmed POS Modernisation Developer 100% from 2 Sep 2026; Ravi Shankar Claims Portal QA 100% from 12 Nov 2026; Karan Mehta POS Modernisation Developer 100% to 4 Dec 2026 (Ending soon); Karan Mehta Route Optimiser Developer "—" 1 Mar – 27 Nov 2026 (Ended); Arjun Subramanian Warehouse App Developer 0% to 31 Dec 2026 (Ending soon); Divya Natarajan Training & L&D Participant 10% to 31 Dec 2026 (Ending soon).
- "Ending" is a hard-coded set of end dates (4 Dec, 27 Nov, 31 Dec 2026), "ended" only 27 Nov (L2610), not a date rule.
- Assignment card (L2612-2618): head initials, person, project, status; progress "Allocation"; meta "Role", "Project manager" (looked up by project), "Assignment dates" (full width); foot note "Time can't be logged after {end}" when ended; primary "Change" (admin, not ended). Admin kebab, ended: "Reassign", "View profile" (toast {person} / "Opening profile…"); current: "Change allocation", "Extend end date" (assign form without the end date), "View profile", separator, "End assignment" (danger) → toast "Ending assignment…" → "Assignment ends today" / "{person} can't log time to {project} after today." with action "Undo". Manager: no menu.

## Project form ("New project" / "Edit {name}", L2624-2647)

- Drawer, compact (460px, full height minus 24px, 12px margin, 16px radius) with three step tabs "Details" (brief), "Schedule & budget" (calendar), "People" (users); a tab shows a red dot when it holds an error after a submit attempt; the first failing tab opens on submit. Section headings are uppercase 12px/700 with dashed top rule.
- Title "New project" / "Edit {name}"; sub "Projects organise timesheets. No tasks or boards." / "Changes apply to timesheets from today.".
- Details: heading "Basics": "Project name" * (placeholder "e.g. POS Modernisation"); "Client" * select (half; placeholder "Choose a client"; Kaveri Retail, Meridian Health, Tessaract Insurance, Orbis Freight, ACUBE Internal); "Jira project key" (half, monospace, placeholder "e.g. KRT"); "Description" (textarea, placeholder "What the project delivers, in a sentence or two"). Heading "Billing": "Billing type" segmented "Billable" / "Non-billable", hint "Billable hours appear on client invoices".
- Schedule & budget: heading "Dates": "Start date" * (half), "End date" (half, hint "Leave empty for ongoing work"); "Status" * segmented "Planned" / "Active" / "On hold". Heading "Budget" with hint "Optional": "Budgeted hours" (number, suffix "h", placeholder "0", half); "Warn at" (number, suffix "%", placeholder "85", half, hint "PM is alerted when hours pass this").
- People: heading "Ownership": "Project manager" * select (placeholder "Choose a manager"; Karthik Raman, Anitha Joseph, Priya Venkatesh); "Timesheet approver" select (placeholder "Same as project manager"; same three). Heading "After creating": switches "Email the project manager", "Assign people right after".
- Validation after a submit attempt (`role="alert"`, error border): "Project name is required.", "Client is required.", "Start date is required.", "Status is required.", "Project manager is required."; end before start → "End date is before the start date."; key not `^[A-Z][A-Z0-9]{1,9}$` → "Use 2–10 capital letters or digits."; warn-at outside 1–100 → "Use 1–100%.". Not checked: budget ≥ 0, unique key or name, client active, dates against existing assignments or logged time.
- Footer (glass): left "{name} · {client}" or "Fill in the three steps, then create"; "Cancel"; primary with check icon "Create project" / "Save changes".
- Toasts: create "Creating {name}…" → "{name} created" / "Assign people so they can log time to it." with primary "Assign people" (opens the assign form for it); edit "Saving {name}…" → "{name} updated" / "Changes apply to timesheets from today.". Data does not change. "Assign people right after" and both email switches have no effect.
- Edit presets (L2567, L2579, L2582): name, client, key, manager, dates, budget; Billing always "Billable"; Status "Completed" becomes "On hold" (Completed is not a choice); Warn at, description and approver not preset.

## Client form ("Add client" / "Edit {name}", L2648-2661)

- Drawer, compact (460px), no step tabs. Title "Add client" / "Edit {name}"; sub "Clients group projects for reporting and invoices.". Save "Add client" / "Save changes"; no footer text.
- Heading "Company": "Client name" * (org icon, placeholder "e.g. Kaveri Retail"); "Industry" select (half; placeholder "Choose industry"; Retail, Healthcare, Insurance, Logistics, Banking, Manufacturing, Internal); "City" (half, "e.g. Chennai"). Heading "Primary contact": "Name" * (half, "Full name"); "Role" (half, "e.g. IT Director"); "Email" (half, "name@company.com"); "Phone" (half, "+91 …"). Heading "Address", hint "Used on invoices": "Billing address" (textarea, "Street, area, city, PIN").
- Validation: "Client name is required.", "Name is required."; bad email → "Enter a valid email.". No client code field; phone not validated.
- Toasts: add "Adding client…" → "{name} added" / "Create a project for them next." with primary "New project" (project form preset client, Status "Planned", Billing "Billable", notify on); edit "Saving…" → "{name} updated".

## Assign form (L2662-2675)

- Drawer, compact (460px). Admin: title "Assign people to a project", sub "People can log time only between these dates.", save "Assign". Manager: "Request an assignment change", "Sent to the IT admin team.", "Send request" (same fields).
- Heading "Who and where": "Person" * select (half; placeholder "Choose a person"; Divya Natarajan, Arjun Subramanian, Meena Krishnan, Vignesh Murugan, Sneha Pillai, Farhan Ahmed, Ravi Shankar, Karan Mehta); "Project" * select (half; "Choose a project"; POS Modernisation, Claims Portal, Policy Admin Revamp, Warehouse App, Training & L&D); "Role on project" select ("Choose a role"; Developer, Tech lead, Frontend, QA, QA lead, Designer, Participant). Heading "Allocation": "Share of their working week" segmented "25%", "50%", "75%", "100%". Heading "Dates": "From" * (half), "To" (half, hint "Empty follows the project end"). Switch "Email them about this assignment".
- Validation: "Person is required.", "Project is required.", "From is required."; to before from → "End date is before the start date.". Not checked: overlap with an existing assignment, dates inside the project's dates, total allocation over 100%, project status.
- Footer text "{person} → {project} · {alloc}". Toasts: admin "Assigning…" → "{person} assigned to {project}" / "They can log time from {from}." (raw ISO date); manager "Sending request…" → "Request sent" / "You'll be notified when it's done.".
- No billable field.

## Lifecycle and rules applied by the script

- Project statuses: Planned → Active ⇄ On hold → Completed. The form offers Planned, Active, On hold; "Put on hold" and "Archive project" are menu toasts; nothing sets Completed. "Archive" (projects and clients) is a separate, undrawn state: "It no longer appears in timesheets", "Its projects stay in reports".
- Timesheet gating stated in copy: on hold → "People can't log time until it's reactivated"; ended assignment → "Time can't be logged after {end}"; completed → "Timesheets can no longer be logged here"; assignment dates → "People can log time only between these dates"; "End assignment" → "can't log time to {project} after today".
- Budget: approved hours vs budgeted hours; warning from 85% (table meter 85–100%, card note, sheet alert); the per-project "Warn at" % is not used by the script. Over budget > 100% is red. Remaining never negative.
- Allocation: hours per week = allocation × 0.4 (a 40 h week); 100% = "Full time".
- Billing in the sheet is derived from the client (ACUBE Internal = non-billable), not from the project's billing field.
- The Jira key doubles as the project code ("Copy Jira key" copies the code; the sheet shows the code as "Jira key", "typed reference only").

## Responsive behaviour

- ≤1100px: card view 2 columns (`.pcard`, `.ac-edge` cards); ≤640px 1 column (L385-386, L492-493). Base card grid `auto-fill, minmax(260px,1fr)` (L315).
- ≤900px: app shell stacks (sidebar on top); sticky offsets change, the admin table's sticky footer moves to 8px (L204, L363-364).
- ≤720px: search full width, status segment loses its margin, right-hand toolbar group wraps (L162, L341).
- Tables keep their minimum width (1000 / 960 / 1060px) and scroll sideways; header row scroll syncs with the body. Drawer is 460px or the viewport minus 24px. Reduced motion turns animations off (L235).

## Illustrative constants (not approved)

- "Now" 7 Dec 2026 (timelines); Jun–Nov and "vs Oct" (client sparklines); "Starts Feb 2027"; chart weeks 8 Sep to 24 Nov.
- Budget warning 85% (also the "Warn at" placeholder); 40 h week for "h / week"; allocation choices 25/50/75/100%; key pattern 2–10 capitals or digits.
- Tab counts "6", "4", "12"; team sizes 9, 5, 0, 0, 2, 48.
- Industries Retail, Healthcare, Insurance, Logistics, Banking, Manufacturing, Internal; roles on project Developer, Tech lead, Frontend, QA, QA lead, Designer, Participant.
- Clients, contacts, addresses and phone numbers (Kaveri Retail, Meridian Health, Tessaract Insurance, Orbis Freight, ACUBE Internal): fictional. Projects KRT, MHC, TSI, ORB, KRW, INT with dates, budgets and descriptions as above.
- People: Suresh Babu (IT admin), Karthik Raman, Anitha Joseph, Priya Venkatesh (managers), Divya Natarajan, Arjun Subramanian, Meena Krishnan, Vignesh Murugan, Sneha Pillai, Farhan Ahmed, Ravi Shankar, Karan Mehta: fictional sample data.

## Inconsistencies and open questions

- Statuses: design "Active / Planned / On hold / Completed" vs approved `active`, `on_hold`, `closed` (owner, 2026-12-05). "Planned" has no approved value; "Completed" maps to `closed`; "Archive" exists in neither. Needs an owner decision or IMP-074 record.
- Permissions: the manager view is read-only and requests changes from "the IT admin team", but the matrix gives project_manager "V C E p" on master data and assignments, and the default `project_manager` role already holds `projects.master.manage` and `projects.assignments.manage` (migration `00009` L2169-2170). The candidate notes (`clients-projects.md` L5) also say PMs edit assignments. The request flow has no entity, approver or status anywhere. HR ("V" / "V a") has no view in the design. Manager scope (own projects only) is not applied: the PM sees all 6 projects, all 4 clients and all 12 assignments.
- Client fields: PRD PRJ-001 and the form ask for industry, city, contact name/role/email/phone and billing address; the design has no client code, while the API requires one. "Used on invoices" and "Billable hours appear on client invoices" imply invoicing, which does not exist (SCOPE-001; rates only behind `projects.billing.*`, PRJ-007, matrix L93).
- Project fields not in PRD PRJ-002 ("Nothing else"): "Jira project key" (separate from the code? the sheet treats them as one), "Warn at" %, "Timesheet approver" (X-18, BR-APR-001 open), email switches. "Billing type" vs per-assignment billability (PRJ-007): the assign form has no billable field although the API requires it for assignments, and assignment rates are not shown here at all.
- Allocation: the API requires 0 < allocation ≤ 100 with two decimals; the design shows 0% and "—" assignments and only offers 25/50/75/100 (edit presets of "60%", "30%", "10%" match no choice). Total allocation across projects is not checked (the resource planner flags > 100%).
- Dates: Karan Mehta's POS assignment ends 4 Dec 2026, before "now" (7 Dec), yet shows "Ending soon" and "-3 days left"; the PM dashboard uses 1 Dec 2026 as today. "Ending" is a hard-coded list.
- Hours: client sparkline puts Kaveri's 812 h in October and 780 h in November, while the PM dashboard shows POS Modernisation 812 h approved in November. Project team avatars and sheet "People" are the same fixed names for every project. The "Hours" tab's 12-week series is synthesised.
- Shared table state: search, segment and filters carry across tabs (one key), so "Active" from Projects empties Assignments; "View" on a client fills the search but keeps any segment.
- Admin edit form resets Billing to "Billable" and turns Completed into On hold; "Raise budget" appears for the read-only manager; the sheet's Billing ignores the project's own flag. Card menus hold actions (hold, archive, copy key) that the table view cannot reach.
- Archive vs reports: archiving a client "keeps its projects in reports" but archiving a project hides it from timesheets; whether either deletes, deactivates or hides is not specified. No audit trail or history is drawn.
- Not determinable from the file: who may create clients (matrix: PM project scope cannot; API: clients need all scope); duplicate checks; what "Email the project manager" sends; time zone of "today"; export; pagination beyond page 1.
- Candidate `clients-projects.md` L14-16 matches the three tabs and "Assign / End assignment drawers"; L20 matches "Managers see Projects (Team › Projects) in the same carded layout; admin keeps the full-width master-data table". Candidate says screens must label sample data (X-32); the HTML has none. X-32 wins.

## Existing code (as of 2026-12-15, branch `security/threat-model`)

API (`openapi/src/paths/projects.yaml`, `billing.yaml`, `me.yaml`; `apps/api/internal/projects/projects.go`, `assignments.go`, `billing.go`; tables `clients`, `projects`, `project_assignments` in `db/migrations/00006_approvals_projects.sql` L47-111):

| Endpoint | Operation | Notes |
|---|---|---|
| `GET /clients` | `listClients` | `status` filter; Client = `id`, `code`, `name`, `status` (`active`/`inactive`), `version` |
| `POST /clients` | `createClient` | `code` (`^[A-Z0-9][A-Z0-9_-]{0,19}$`, unique per tenant), `name` (1-200) |
| `PATCH /clients/{clientId}` | `updateClient` | `name`, `status`; code cannot change |
| `GET /projects` | `listProjects` | `status`, `clientId`, `billable`, `sort`, cursor; Project = code, name, description, client ref, manager (PersonRef or null), `billable`, `estimatedHours`, `startDate`, `endDate`, `status` (`active`/`on_hold`/`closed`) |
| `POST /projects`, `GET/PATCH /projects/{projectId}` | `createProject`, `getProject`, `updateProject` | `billable` defaults false; code and client cannot change |
| `GET/POST /projects/{projectId}/assignments` | `listProjectAssignments` (`onDate`), `createAssignment` | `employeeId`, `startDate`, `endDate?`, `allocationPercent` (> 0, ≤ 100), `billable` (required), `roleOnProject` (≤ 100 chars); no overlap per person and project (exclusion constraint) |
| `PATCH /projects/{projectId}/assignments/{assignmentId}` | `updateAssignment` | `endDate`, `allocationPercent`, `billable`, `roleOnProject` (ending = setting `endDate`) |
| `GET /me/assignments` | `listMyAssignments` | the employee's own |
| `/projects/{projectId}/billing/rates`, `/projects/{projectId}/assignments/{assignmentId}/billing/rates`, `/billing/assignments-without-rate` | `listProjectRatesOn`, `listAssignmentRates`, `setAssignmentRate`, `listAssignmentsWithoutRate` | `projects.billing.*` only |
| `GET /reports/timesheet-hours` | `getTimesheetReport` | approved and awaiting hours by client and project for a period (needs `reports.view` and others) |

Permissions: `projects.master.view/manage`, `projects.assignments.view/manage`, `projects.billing.view/manage`. A grant for all branches = all scope; a branch-limited grant = project scope (projects whose manager is the caller's employee); clients and rates need all scope (projects.go L2-5). Timesheets only accept projects the employee is assigned to on the day and that are not `closed` (timesheets.go L399, L468).

Web (`apps/web/features/projects/`, routes under `apps/web/app/(app)/`):
- `/projects?tab=projects|clients` (`app/(app)/projects/page.tsx`): header "Clients & projects", two tab links (no Assignments tab). `ProjectsPanel` (projects.tsx): status segment (All / Active / On hold / Closed), table min 820px with Project, Manager, Timeline, Billing, Status; `ProjectDialog` (Client, Code, Name, Description, Manager, Billing, Start date, End date, Estimated hours, Status on edit). `ClientsPanel`: status filter, table Client, Code, Status; client dialog (code and name).
- `/projects/[projectId]` (project-detail.tsx): facts (Manager, Timeline, Estimated effort …), Assignments table with assign/edit dialog (Person, Start date, End date, Allocation (%), Billing, Role on the project), Billing rates section with "Set a rate" (permission-gated).
- `/me/projects` (my-projects.tsx; MyProjects design): Current / Upcoming / Past, notes that hours arrive with timesheets.
- Tests: `projects.test.tsx`, `projects_integration_test.go`.

New versus reuse:
- Reuse: project and assignment CRUD, project-scope enforcement, billing endpoints, timesheet gating by assignment and `closed` status.
- New data: client industry, city, primary contact (name, role, email, phone) and billing address (PRJ-001 lists them; API and table have none); project "Warn at" %, timesheet approver and "Planned"/archive states only if the owner approves (conflicts above); tenant-wide assignment list (today only per project or `/me`), with "Current" / "Ending in 30 days" filters; approved hours per project (to date, last 12 weeks, last week submitted/approved/pending) and per client per month, readable with project scope; team members per project for avatars; the PM "request assignment change" flow if kept.
- New UI: the design's three-tab page (Assignments tab, card views, kit toolbar with filters/group/sort, timeline, hours-vs-budget meter, avatars and sparkline cells), the project sheet (Overview / Hours / Team), the stepped project drawer and the client and assign drawers, and the manager's read-only "Projects" variant. The mapping routes it to `/projects/master`; the app uses `/projects` and `/projects/[projectId]` today.
