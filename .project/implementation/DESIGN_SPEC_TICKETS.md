# Help desk (tickets): design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/Tickets.dc.html`, 2,345 lines), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv`): row 01-07 "Help desk · my tickets" (employee, "All roles", notes `06-modules/employee-portal.md`) and row 11-04 "Help desk · IT queue" (it_admin, notes `06-modules/assets.md`), both on `/help-desk`, both pointing at this one file; there is no row for the HR or payroll queue. Candidate notes: `employee-portal.md` § Help desk (employee) L61-65, `assets.md` § Help desk (IT queue) L37-39, `organization.md` L24 (routing list), `notifications.md` L11 (event "ticket replies"). Requirements: PRD HELP-001 (L399, Could, Post-MVP, Proposed), ORG-006 (L163, routing in master lists), NOTIF-005 (L361, "ticket replies"); BR-SCOPE-001 (approved) keeps help desk post-MVP. Permission matrix row "Help desk (Post-MVP)" (`ROLE_PERMISSION_MATRIX.md` L110): employee "V C o"; people_manager, project_manager, finance_viewer, org_admin "—"; hr "V E (HR queue)"; payroll "V E (payroll queue)"; it_admin "V E (IT queue)". One file holds two views chosen by role (`shared:["employee","manager","hr","payroll","admin","superadmin"]`, L2293; queue map `QUEUE` L2289): requester (employee, default; also manager) and agent (admin → queues IT and Facilities; hr → HR; payroll → Payroll; superadmin → all four).

Every category, topic, response time, SLA percentage, threshold, reopen window, ticket number, date and name in the design is illustrative, not approved: no business rule covers help desk categories, routing, SLA targets, priorities, reopen or closure (none is recorded in `.project/BUSINESS_RULE_DECISIONS.md`; HELP-001 is Proposed). A build must take each from data or from configurable, versioned provisional defaults with their source, and label sample data (X-32). See "Illustrative constants" at the end.

## Anchors

- Page `.ac-page` L1045; support-view banner L1046; header card `.ig-hcard.hk-head` L1047-1059 (title L1050, subtitle L1051, actions L1053-1058, KPI strip `.hk-stats` L1059). No header tabs.
- "What do you need help with?" topic card (`isReq`) L1060-1073 (header and "Something else" L1062, tile grid `.cr-grid` L1063-1071).
- Table box `.tbox` L1074-1371: toolbar L1076-1103 (search L1078, Filter L1079-1081, Sort L1082-1084, Group L1085-1087, status segment L1089-1095, table/card toggle L1096-1101); filter chips L1104-1116; header row L1118-1128; popovers L1128-1158; selection bar L1159-1180 (unused: table not selectable); card view L1181-1323 (empty state L1321); table rows L1324-1363 (group header L1328-1335, cell types L1341-1355, meter cell L1349, empty state L1360); footer L1364-1370.
- Form drawer/modal L1375-1439 (fields L1392-1429, textarea L1410-1413, segmented L1414-1419, switch L1420-1425, error L1427, footer L1432-1436).
- Record sheet L1440-1595 (head L1444-1455, actions L1456-1461, tabs L1462-1464, alert L1468-1474, steps L1486-1496, kv L1509-1515, previous/next nav L1589-1592). Toast L1646-~1672.
- CSS: KPI strip L652-656, L690; topic card `.cr-*` L845-863 (grid 3 columns L850, 2 columns ≤1000px L851); meter `.tmeter` L528-529; status cell `.tstat` L662-665; card view `.tcards` L315; media queries L162, L204, L326, L341, L364, L851; reduced motion L235.
- Script: nav sets (Help desk entries and badges) L1750-1782; `ME` (signed-in people per role) L1783-1790; `crumbsOf` L1828; `baseVals` L1837; `toastRun` L1982; `flash` L1995; `TONE` L2000-2001; cells `C` L2008-2029 (`status` L2016, `ent` L2019, `meter` L2020); `hk` L2030-2031; `acts` L2036; `tableVals` L2043-2169 (footer "Showing n of N" L2156); `drawerVals` L2170-2205 (required message L2176, modal rule L2191, widths L2196); `sheetVals` L2206-2221; `alertSec` L2247; `stepsSec` L2254-2255; `kvSec` L2268; `openDrawer` L2269; data `TK` L2276-2287, `STT`/`PRT` L2288, `QUEUE` L2289.
- `class Component` L2290-2341: role, queue and scope L2294-2296; title/subtitle L2297-2298; crumbs L2299; `upd` L2300; KPIs L2303-2304; action L2305; topics L2306-2307; "Something else" L2308; category icons `CI` L2309; columns L2310-2311; table L2312-2322; sheet L2323-2330; new-ticket form L2332-2335; reply form L2336-2337.

## Shared frame

- Header card as in the kit: h1 (24/32, 600) and subtitle (13px muted). Title (L2297): requester "Help desk"; admin "IT help desk"; hr "HR help desk"; payroll "Payroll help desk"; superadmin "Help desk". Subtitle (L2298): requester "Raise a request to IT, HR, payroll or facilities and follow it to the end."; agent "Tickets raised to your team. Pick one up, reply and resolve within the SLA."
- Breadcrumbs: employee, manager and superadmin "Support & growth › Help desk" (L2293); admin "Operations › Help desk"; hr "Organisation › Help desk"; payroll "People › Help desk" (L2299).
- Navigation (L1754-1773): "Help desk" (life icon) under "Support & growth" for employee and manager; under "Organisation" for hr (badge 5), "People" for payroll (badge 4), "Operations" for admin (badge 7). Superadmin's nav has no Help desk entry, although the page gives it the all-queues view.
- Action (every role, L2305): "Raise a ticket" (primary, plus) opens the new-ticket form preset Team "IT", Priority "Normal".
- KPI strip: grid `repeat(auto-fit,minmax(180px,1fr))`, 4 cells built by `hk()` (icon chip in the tone; sub-line colour from the last argument, else muted).
- Statuses and tones (`STT`, L2288): Open warn; In progress info; Waiting on you warn; Resolved ok; Closed neu. Agents see "Waiting on you" relabelled "Waiting on requester" in the table and sheet (L2321, L2328). Priorities (`PRT`): Low neu; Normal info; High warn; Urgent err. Badges 22px, 4px radius, 12px/600 with a 6px dot (L1343).
- Categories and icon tones (`CI`, L2309): IT (monitor, info), HR (person, pri), Payroll (rupee, ok), Facilities (building, warn).

## Requester view (employee, manager)

KPIs (L2304), computed over the tickets of "Divya Natarajan":

| Label | Value (sample) | Sub-text | Tone |
|---|---|---|---|
| Open | count not Resolved/Closed = 2 | "Being worked on" | pri (inbox icon) |
| Waiting on you | count "Waiting on you" = 1 | "Reply to keep it moving" (warning colour) | warn (message icon) |
| Resolved this year | "9" (static) | "Avg 1.6 days" | ok |
| First reply | "1h 40m" (static) | "Average this quarter" | info (clock) |

### "What do you need help with?" (L1060-1073)

- Card `.cr-card` (14px radius, border, shadow). Header: h2 "What do you need help with?" (15px/600), p "Pick a topic and we'll fill in the form and send it to the right team." (12.5px muted); right button "Something else" (chevron) opens the blank form (Team "IT", Priority "Normal").
- Grid 3 equal columns (2 at ≤1000px). Each tile is a button: 38px icon chip (11px radius, tone by index: primary, info, success, warning, c3, error), title (13.5px/600), hint (12.5px fg-2), meta line "{team} team" · "{eta}" (11.5px muted), chevron revealed on hover.
- Tiles (L2306): "Password or account" / "Reset, unlock or set up two-factor" / IT / "Usually within 1 hour"; "VPN or network" / "VPN drops, Wi-Fi, slow internet" / IT / "Usually within 2 hours"; "Payslip or tax" / "Deductions, TDS, Form 16" / Payroll / "Usually within 1 day"; "Leave or attendance" / "Balance, missed check-in, WFH" / HR / "Usually within 4 hours"; "Personal details" / "Address, bank, emergency contact" / HR / "Usually within 1 day"; "Access card or desk" / "Card not working, desk, parking" / Facilities / "Usually same day".
- Click opens the new-ticket form preset Team = tile team, Priority "Normal", Subject "{tile title}: " (L2307).

### Table "My tickets" (L2312-2322)

- Toolbar: search (placeholder "Search tickets", 250px; matches code, subject, requester, category); "Filter" (fields "Category" IT/HR/Payroll/Facilities, "Priority" Low/Normal/High/Urgent, "Status" Open/In progress/Waiting on you/Resolved/Closed; values show counts; chips "{field} is X" with is/is not flip and "Clear all"); "Sort" (any labelled column; text compare, so priority sorts alphabetically); "Group" (No grouping, Category, Priority, Status); status segment (aria "Status") "Open", "Resolved", "All" each with count ("Resolved" holds Resolved and Closed; sample 2 / 2 / 4); table/card view toggle (remembered per table).
- Columns (min width 800px, scrolls sideways): Ticket `minmax(260px,2fr)` (category icon tile, subject 600, sub-line "{code} · {category}"); Priority 100px badge; Assigned to `minmax(160px,1.1fr)` (30px avatar + name linking to the profile, sub "{category} team"; or text "Unassigned" / "Waiting for the team", muted); Status `minmax(150px,1fr)` (status pill with sub "Updated {when}"); action 80px "Open" (aria "Open {code}") opens the sheet. Not selectable; no bulk actions. No SLA column for requesters.
- Footer "Showing {n} of {N}" with previous/next page buttons (previous disabled). Empty state "Nothing matches" / "Try a different filter or search." No "no tickets yet" empty state is drawn.
- Rows (own, L2277-2286): HD-2026-1184 "VPN disconnects every 20 minutes" IT High, Suresh Babu, In progress, "Today 10:42"; HD-2026-1179 "Payslip shows wrong PT for November" Payroll Normal, Lakshmi Iyer, Waiting on you, "Yesterday"; HD-2026-1171 "Update permanent address" HR Low, Priya Venkatesh, Resolved, "28 Nov"; HD-2026-1158 "Monitor flickering" IT Normal, Suresh Babu, Closed, "20 Nov".
- The manager sees exactly this view with Divya Natarajan's tickets ("mine" is hard-coded, L2296).

## Agent view (admin, hr, payroll, superadmin)

- Scope: tickets whose category is in the role's queue (L2296). Sample: admin 5 (IT + Facilities), hr 2, payroll 3, superadmin 10. No topic card.
- KPIs (L2303): "Open in queue" "{open count}" "Across {queues joined by ', '}" (pri; admin 4, "Across IT, Facilities"); "Unassigned" "{open with no assignee}" "Pick one up" (warn, sub warning; admin 1); "Close to SLA" "{open with SLA ≥ 85}" "Above 85% of the time allowed" (err, sub error; admin 2); "Resolved this week" "14" (static) "Avg first reply 1h 12m" (ok, sub success).
- Table "Ticket queue" (min 1000px), same toolbar, filters, segment and footer as the requester table. Columns: Ticket `minmax(240px,1.8fr)`; Requested by `minmax(150px,1fr)` (avatar, name linking to profile, sub = branch); Priority 92px; SLA `minmax(130px,.9fr)`; Assignee `minmax(140px,1fr)` (person with sub "Assignee", or "Unassigned" with sub "Pick it up" in warning colour); Status `minmax(130px,.9fr)`; action 72px "Open". Not selectable; no row-level Assign/Resolve buttons; no bulk actions.
- SLA meter cell (L2319, L1349): open ticket → bar at {sla}% with label "{age} old" and right-hand sub "Due soon" when sla ≥ 85 (label, sub and bar in warning colour) else "{100 − sla}% left"; Resolved/Closed → full bar "Met" / "Within SLA" in success colour (always, whatever the actual time).
- Queue rows (others, L2280-2285): HD-2026-1190 "New joiner laptop for Rahul Menon" IT Urgent, Priya Venkatesh (Chennai HQ), unassigned, Open, 40m, 88%; HD-2026-1188 "Access card not working at gate 2" Facilities Normal, Arjun Mehta (Bengaluru), Ravi Kumar, In progress, 3h, 55%; HD-2026-1186 "Form 16 for previous employer" Payroll Normal, Meena Krishnan, unassigned, Open, 6h, 62%; HD-2026-1182 "Maternity leave policy question" HR Normal, Nithya Raman (Hyderabad), Priya Venkatesh, In progress, 1d, 35%; HD-2026-1177 "Jira access for Claims Portal" IT High, Farhan Ahmed (Coimbatore), Suresh Babu, Open, 2d, 96%; HD-2026-1162 "Salary advance repayment schedule" Payroll Low, Vikram Iyer (Pune), Lakshmi Iyer, Resolved, 7d. Divya's four tickets (above) also appear in the matching queues (1184 at 72%, 1179 at 40%).

## New-ticket form ("Raise a ticket", L2332-2335)

- Five fields, so the kit renders a right-hand side drawer (520px, full height minus 24px, 12px margin, 16px radius) over a scrim; Esc, scrim and close button dismiss it (L2191-2198). Body is a 2-column grid; every field is full width.
- Title "Raise a ticket"; sub "We'll route it to the right team".
- Fields (labels 13px/600, required " *" in error colour, inputs 38px, 8px radius, surface-2):
  1. "Team" * segmented radiogroup: "IT", "HR", "Payroll", "Facilities" (preset from the entry point).
  2. "Subject" * text, placeholder "One line that sums it up".
  3. "Details" * textarea (3 rows, vertical resize), placeholder "What happened, since when, and what you've tried".
  4. "Priority" * segmented: "Low", "Normal", "High", "Urgent" (preset "Normal").
  5. "Attach a screenshot or file" switch row (`role="switch"`). On/off flag only: no file picker, file type, size, count or preview is drawn, and the flag is not stored on the ticket.
- Validation, shown only after a submit attempt, under the field in error colour with `role="alert"`: "Team is required.", "Subject is required.", "Details is required.", "Priority is required." (L2176). No length limits or other checks.
- Footer (glass): left text "Urgent tickets also page the on-call person."; "Cancel" (ghost); "Submit ticket" (primary, check icon).
- Submit: toast loading "Submitting ticket…", success "HD-2026-1191 raised" / "The {team} team usually replies within {"30 minutes" if Urgent, else "4 working hours"}." The new row (L2334): code "HD-2026-1191" (fixed), requester "Divya Natarajan", branch "Chennai HQ", unassigned, "Just now", age "0m", SLA 0%, status Open; prepended to the list. Agents get the same form and the ticket is still filed as Divya's.

## Reply form ("Add a reply", L2336-2337)

Two fields, so a centred modal (480px, max-height 86vh). Title "Add a reply"; no sub; no footer text. Fields "Message" * (textarea; "Message is required.") and "Attach a file" (switch, flag only). Save label "Send reply"; toasts "Sending…" → "Reply sent" / "The assignee has been notified." Effect: status "In progress", updated "Just now" (also when the ticket is unassigned). The message text is not stored or shown anywhere.

## Record sheet (ticket detail, L2323-2330)

- Right-hand sheet (480px). Head: 36px icon tile (life-ring), title = subject, status badge (tone; agent label "Waiting on requester"), meta "{category} • {priority} priority • [chip "Updated {when}"]"; close button; actions row; tabs "Details" and "Activity" (count badge "3", static); footer nav "Previous"/"Next" with neighbouring subjects (Alt+↑/↓ also move; Esc closes). The ticket code is passed to the sheet but not rendered (no code or copy control in the markup).
- Details: requester only, status "Waiting on you" → alert (warn) "Waiting for your reply" / "Lakshmi asked for the November payslip PDF. Reply so the ticket keeps moving." (static text for any such ticket). Then key-values "Request": "Description" (details text); "Requested by" "{name} · {branch}"; "Assigned to" (name or "Unassigned"); "SLA" ("Met" when Resolved/Closed, else "{sla}% of time used").
- Activity (steps, L2330): "Ticket raised" sub "By {requester}" time = last-updated value (done); "Picked up by {assignee}" (done) or "Waiting to be picked up" (now); "Resolved" (done) when Resolved/Closed, else "Working on it" (now if assigned, todo if not). Step states as in the kit: done success tick, now warning with pause icon on surface-2, todo muted dashed. No conversation thread, messages, attachments, internal notes, status-change history or rating are drawn.
- Actions (L2324-2327):
  - Agent, Resolved/Closed: "Reopen" (undo) → In progress, toast "{code} reopened".
  - Agent, open and unassigned: "Assign to me" (user) → assignee = signed-in agent (`ME[role].name`), In progress, toast "Assigned to you"; and "Resolve" (primary, check).
  - Agent, open and assigned (to anyone): "Ask requester" (mail) → "Waiting on you", toast "Asked {requester first name} for details" (no message asked); and "Resolve".
  - "Resolve": toast loading "Resolving {code}…", success "Resolved" / "{requester} has been notified and can reopen within 7 days."; status Resolved, SLA 100. No resolution note asked.
  - Requester, Resolved/Closed: "Reopen" (undo) → Open, toast "{code} reopened" (the 7-day window is not checked).
  - Requester, open: "Add a reply" (primary, mail) closes the sheet and opens the reply modal; "Close ticket" (x) → Closed, toast "{code} closed" (no confirmation).
  - Not drawn: agent reply, internal note, reassign or unassign, transfer to another category/queue, priority change, escalation, merge, agent close, delete.

## Lifecycle and rules applied by the script

- Statuses: Open (raised, unassigned) → In progress (assigned, or after a requester reply) ⇄ Waiting on you (agent "Ask requester"; requester reply returns it to In progress) → Resolved (agent, from any open state, assigned or not) → Closed. Requester may close any open ticket. Reopen from Resolved or Closed: requester → Open, agent → In progress. No automatic Resolved → Closed step is drawn (sample HD-2026-1158 is Closed); no on-hold, cancelled, duplicate or escalated state.
- Categories: IT, HR, Payroll, Facilities (one per ticket; the form calls it "Team"). Topics are presets over categories, not stored.
- Routing and assignment: a ticket goes to the queue of its category (`QUEUE`); assignment is self-service "Assign to me" (KPI "Pick one up"). The routing list in `Organisation.dc.html` (L2446, L2543-2544) instead says "New tickets in this category are emailed to the team and assigned in turn" with a team email and handlers per category.
- Priorities: Low, Normal, High, Urgent, chosen by the requester; "Urgent tickets also page the on-call person." No agent change of priority.
- SLA: a single percentage of "time allowed" per ticket (seeded); "Close to SLA"/"Due soon" at ≥ 85%; "Met" on Resolved/Closed. Targets per priority or category, business hours, pause while waiting on the requester, first-reply versus resolution SLA and breach handling are not specified. Expectation text: tile ETAs, "30 minutes" (Urgent) / "4 working hours" (others).
- Replies: requester only, via the reply modal; content not kept. Agents have no reply action (only "Ask requester"). Internal notes: none. Attachments: on/off flags only.
- Reopen and close: "can reopen within 7 days" (resolve toast) and the email "reply to this email within 7 days to reopen it"; not enforced in the page.
- Satisfaction: only the email template's button "Rate the support"; no rating screen.
- Notification (`Integrations.dc.html` L2281, group "Assets & help desk"): "Ticket resolved", when "When a help desk ticket is resolved"; subject "Resolved: {ticket_title} ({ticket_id})"; heading "Your ticket is resolved"; body "IT marked your ticket as resolved. If the problem is back, reply to this email within 7 days to reopen it."; button "Rate the support" (path "helpdesk"); facts "Ticket" {ticket_id}, "Subject" {ticket_title}; footer reason "You raised a help desk ticket."; sign-off team "IT team, ACube" (L2323). Sample values `ticket_id:"HD-2381"`, `ticket_title:"Laptop battery drains fast"` (L2257). No template for new ticket, reply, assignment, "waiting on you" or SLA breach, although NOTIF-005 lists "ticket replies".
- Tenancy: the superadmin support-view banner (L1046) "You're seeing this company's data as Super admin. Every action is recorded in their audit log." applies here as on every page.

## Responsive behaviour

- ≤1000px: topic grid 2 columns (no 1-column step on phones; the tile border rules assume 3 columns, L853-854).
- ≤900px: app shell stacks (sidebar on top), sticky offsets change (L204, L364).
- ≤720px: toolbar search full width, status segment loses its margin (L162, L341).
- Tables keep their minimum width (800px requester, 1000px agent) and scroll sideways; header row scroll syncs with the body. Card view: `auto-fill, minmax(260px,1fr)` (L315). KPI strip reflows (`auto-fit`, min 180px). Reduced motion turns animations off (L235).

## Illustrative constants (not approved; no help desk rule exists)

- Ticket numbers "HD-2026-1158" to "HD-2026-1190"; new "HD-2026-1191" (fixed); email sample "HD-2381".
- Topic ETAs: 1 hour (password), 2 hours (VPN), 4 hours (leave), 1 day (payslip, personal details), same day (facilities); reply promise 30 minutes (Urgent) / 4 working hours.
- SLA: "Due soon" / "Close to SLA" at ≥ 85% of time allowed; seeded percentages 35-96%.
- Reopen window 7 days. On-call paging for Urgent.
- KPI statics: requester "9" resolved this year, "Avg 1.6 days", first reply "1h 40m"; agent "14" resolved this week, "Avg first reply 1h 12m". Nav badges 5 (hr), 4 (payroll), 7 (admin). Activity tab count "3".
- People: Divya Natarajan (requester), handlers Suresh Babu, Lakshmi Iyer, Priya Venkatesh, Ravi Kumar; requesters Priya Venkatesh, Arjun Mehta, Meena Krishnan, Nithya Raman, Farhan Ahmed, Vikram Iyer; branches Chennai HQ, Bengaluru, Hyderabad, Coimbatore, Pune: fictional sample data.

## Inconsistencies and open questions

- Scope: HELP-001 is Could / Post-MVP / Proposed and BR-SCOPE-001 keeps help desk post-MVP; there is no business rule for categories, routing, SLA, priorities, reopen or closure. All need owner decisions before build.
- Roles: the page gives superadmin all four queues and admin the Facilities queue; the matrix gives it_admin only the IT queue, org_admin "—", and no one a Facilities queue. Superadmin's nav has no Help desk entry. The matrix gives people_manager and project_manager "—" while the page shows managers the requester view (the matrix's employee role covers them). Who handles Facilities is open (`Organisation.dc.html` routes "Facilities & travel" to "Ganesh K (Admin), travel desk").
- Routing: Tickets uses self-assignment from a shared queue; the routing list says tickets are emailed to a team address and "assigned in turn"; its category names ("IT & hardware", "HR & policies", "Payroll & tax", "Facilities & travel") differ from the ticket categories.
- Candidate vs 2026-12-12: candidate `employee-portal.md` L65 promises an SLA meter in "My tickets", a sub-line "Due in 3h", and a sheet with "a conversation thread, attachments and reopen"; candidate `assets.md` L39 promises an agent "Reply drawer". The 2026-12-12 file has no requester SLA column, no thread, no attachments, no agent reply. The candidate's "New ticket drawer" is titled "Raise a ticket" here. X-32 (label sample data) is not applied in the HTML; X-32 wins.
- Data scope bugs: "mine" is hard-coded to Divya Natarajan (manager sees her tickets); tickets raised by an agent are filed as Divya's; the payroll user (Lakshmi Sundaram) sees payroll tickets assigned to "Lakshmi Iyer"; Priya Venkatesh is both a requester and the HR handler.
- Agent actions: "Ask requester" asks no question; "Resolve" asks no resolution note and works on unassigned tickets; "Assign to me" is offered only when unassigned (no take-over or reassign). Requester "Close ticket" has no confirmation. Reply sets In progress even when unassigned.
- Text: the "Waiting for your reply" alert is a fixed sentence about Lakshmi and a payslip PDF; "Ticket raised" shows the last-updated time; the email body says "IT marked your ticket as resolved" for every category; email ticket id format "HD-2381" differs from "HD-2026-1184".
- SLA: values are seeded percentages; "Met" is shown for any closed ticket; the SLA basis (per priority/category, working hours, pause while waiting) and breach actions are not determinable. Priority sorts alphabetically.
- Not determinable from the file: attachment rules and storage (legacy `SUPPORT.Tickets.AttachmentName`, D-12); internal notes; satisfaction rating flow beyond "Rate the support"; inbound email replies ("reply to this email … to reopen"); on-call paging target; ticket-number format and yearly reset; confidentiality of HR and payroll tickets (who else may see them); auto-close of Resolved tickets; audit trail.
