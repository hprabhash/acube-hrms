# Exits and settlement: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/Exits.dc.html`, 2,374 lines), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv` L21): row 03-05 "Exits & full-and-final settlement", route `/hr/exits`, primary role hr, roles "HR, Payroll", notes `06-modules/hr.md`. The candidate overlay has no exits section; the notes are in the base `design-2026-12-08/06-modules/hr.md` § "Exits & full-and-final" (L36-45). Related candidate notes: `employee-portal.md` L34 (HR "Initiate exit"), L36 and L53 (profile tab "Separation: resignation flow"); `loans.md` L18 (gratuity "Estimate for an exit date"); `organization.md` L22 (separation types list); `payroll.md` L97 and L99 (final settlement payslip; relieving and experience letters). The employee-side flow lives in `Profile.dc.html` (Separation tab, below). One file, one view: `shared:["hr","payroll","superadmin"]`, default role hr (L2342). All three roles see the same KPIs, table, sheet and actions; only the breadcrumb changes for payroll. Any other stored role falls back to hr (kit `baseVals` L1899).

PRD: HR-010 "Exits and clearance" (Should, Post-MVP, Proposed, L195); HR-011 "Full and final settlement" (Must, Post-MVP, **Blocked**, L196); AUTH-013 "Exited employees lose access on their last working day" (L147). `.project/research/EXIT_SETTLEMENT_RESEARCH_2026-12-15.md` § 0 already summarises this file (types, four clearance teams, F&F statuses, the sample formula at L2349-2350, the 7.11 alert) and the handbook (6.1-6.3, 7.9, 7.11), and records three conflicts: handbook 7.11 vs the state Shops Acts and the OSH Code, handbook "CTC pay" vs the design's gross ÷ 30, and the design's gratuity on basic vs the BR-GRT-001 default. The legal research is not repeated here.

Every separation type, notice term, clearance team, formula, rate, amount, date, deadline and name in the design is illustrative, not approved: BR-EXT-001 (notice, shortfall recovery, leave during notice, final settlement) is open, BR-GRT-001 (gratuity) is open in the decisions table (L60), and the exits row (L89) is "Provisional defaults (2026-12-15)". A build must take each from data or from configurable, versioned provisional defaults with their source, and label sample data (X-32). See "Illustrative constants" at the end.

## Anchors

- Page `.ac-page` L1114; support-view banner L1115; header card `.ig-hcard.hk-head` L1116-1128 (title L1119, subtitle L1120, actions L1122-1127, KPI strip `.hk-stats` L1128). No header tabs.
- Table box `.tbox` L1128-1425: toolbar L1130-1157 (search L1132, Filter L1133-1135, Sort L1136-1138, Group L1139-1141, status segment L1143-1149, table/card toggle L1150-1155); filter chips L1158-1170; header row L1172-1182; popovers (filter/sort/group) L1182-1212; selection bar L1213-1234 (not used: table not selectable); card view L1235-1377 (plain card L1311-1373, empty state L1375); table rows L1378-1417 (group header L1382-1389, cell types L1394-1410, empty state L1414); footer L1418-1424.
- Form drawer/modal L1429-1493: present in the kit but not used by this page (no `drawerVals` call in the component).
- Record sheet L1494-1649 (head L1498-1515, tabs L1516-1518, alert L1522-1528, steps L1540-1550, kv L1563-1570, previous/next nav L1643-1646). Toast L1700 onwards.
- CSS: KPI strip L652-655, L690; sheet nav `.shnav` L250-255; cards `.tcards` L315; media queries L162, L204, L326, L341, L364, L385-386; reduced motion L235.
- Script: nav `NAVSETS` hr L1816 ("Exits & settlement", logout icon, badge 3), payroll L1822 (badge 2), none for superadmin; `toastView` L2015-2031; `toastRun` L2036-2048 (default 1200 ms); `flash` L2049-2052; `TONE` L2054-2055; cells `C` L2062-2083 (`bar` L2069); `kpi` L2087-2089; `acts` L2090-2096; `tableVals` L2097-2223 (footer L2210, "Export selected"/"Copy names" L2219-2221, unreachable); `sheetVals` L2260-2275; `alertSec` L2301; `stepsSec` L2308-2309; `kvSec` L2322; data `EX` L2330-2336, `FFT` L2337, `fmt` L2338.
- `class Component` L2339-2370: role and crumbs L2342-2343; `upd` L2345; header action L2346; KPIs L2347-2348; settlement `ff()` L2349-2351; table L2352-2357; sheet actions L2358-2362; sheet head and tabs L2363-2364; Clearance L2365; Exit interview L2366; Full & final L2367.
- Employee side, `Profile.dc.html`: role flags L2595 (`isHR` = hr or superadmin, `self_` = employee); tab list L2600 (tab "Separation", count "1" when one is in progress, shown to every role); Separation pane markup L1636-1673; `SEPSTEPS` L2668; `v.sep` L2669-2679; `sepTerms` L2680; form `resign` L2694-2696.

## Shared frame

- Header card as in the kit: h1 "Exits & settlement" (24/32, 600, L1119); subtitle "Resignations through clearance, full & final settlement and relieving letters." (L1120). Buttons 32px; primary 14px padding/600.
- Breadcrumbs: hr and superadmin "People › Exits & settlement" (L2342); payroll "Payroll › Exits & settlement" (L2343).
- Action (all roles): "Record separation" (primary, plus, L2346). It opens no form: toast "Start from the employee's profile" / "Open Profile › Separation to record a resignation or termination."
- KPI strip: grid `repeat(auto-fit,minmax(180px,1fr))`, 4 cells; tone from `kpi()` (L2087): error colour → err, warning → warn, success → ok, else info if label/value has "₹", "pay", "amount", "cost" or "value", else pri. Sub-text takes the warning/success colour where one is passed.
- Support view (superadmin, other tenant): banner "Support view · {company}" / "You're seeing this company's data as Super admin. Every action is recorded in their audit log." with "Exit support view" (L1115).

## View (hr, payroll, superadmin; L2347-2357)

KPIs (L2348):

| Label | Value (sample) | Sub-text | Tone |
|---|---|---|---|
| In progress | count with F&F not "Paid" = 4 | "Resignations and contract ends" | pri |
| Leaving this month | "2" (fixed) | "By 31 Dec" | pri |
| F&F pending approval | count with F&F "Awaiting approval" = 1 | "Payroll to approve" (warning colour) | warn |
| Attrition (12 months) | "11.4%" (fixed) | "Down from 13.1%" (success colour) | ok |

### Exits table (L2352-2357)

- Label "Exits", min width 1180px (scrolls sideways). Not selectable, so no checkbox column, selection bar or bulk actions.
- Toolbar: search (placeholder "Search people", 250px; matches name, role line and type); "Filter" with three fields: "Type" (Resignation, Termination, Retirement, End of contract, Absconding, Medical), "Fit to rehire" (Yes, No, Review, Not decided; an empty value counts as "Not decided"), "F&F status" (Not started, Calculating, Awaiting approval, Paid); values show counts; chips "{field} is {value}" with is/is not flip and "Clear all". "Sort" (any column except the button; date compare on "d Mon yyyy", else text; ↑/↓). "Group" (No grouping, Type, Fit to rehire, F&F status). Status segment (aria "Status"): "In progress" (default), "Completed", "All", each with a count (sample 4 / 1 / 5). "Completed" = F&F "Paid"; "In progress" = everything else. Table/card toggle (remembered per table, key `acube.view.x`).
- Columns:

| Column | Width | Cell |
|---|---|---|
| Employee | `minmax(220px,1.6fr)` | 30px avatar; name links to `Profile.dc.html`; sub-line role "{designation} · {branch}" |
| Type | 130px | badge, neutral tone |
| Last working day | 130px | date; sub-line "Resigned {date}" unless the resignation date is "—" |
| Notice | `minmax(130px,1fr)` | text ("Served", "Serving", "Short by 16 days", "Not applicable"); warning colour when there is a shortfall |
| Clearance | `minmax(150px,1.1fr)` | 6px bar at cleared ÷ 4, label "{n} of 4 teams"; warning fill when fewer than 2 are cleared |
| Rehire | 100px | badge "Yes" ok, "No" err, other value (e.g. "Review") warn, empty "—" neutral |
| F&F | 150px | badge: Paid ok, Awaiting approval warn, Calculating info, Not started neutral (`FFT`, L2337) |
| (none) | 80px | "Open" (aria "Open {name}") opens the record sheet |

- Card view: plain cards (grid `auto-fill, minmax(260px,1fr)`, L315), the Employee cell on top, the other columns as label/value rows, "Open" at the foot.
- Footer "Showing {n} of {N}" (N counts rows after search and filters, across all segments; default "Showing 4 of 5") with previous/next page buttons (previous disabled). Empty state "Nothing matches" / "Try a different filter or search." No "no exits yet" empty state is drawn.
- Rows (L2331-2335):

| Employee | Role | Type | Resigned | LWD | Notice | Clearance | Rehire | F&F |
|---|---|---|---|---|---|---|---|---|
| Kavya Iyer | QA Engineer · Coimbatore | Resignation | 3 Jan 2023 | 3 Mar 2023 | Served | 4 | Yes | Paid |
| Rohan Das | Software Engineer · Bengaluru | Resignation | 2 Nov 2026 | 31 Dec 2026 | Serving | 1 | (empty) | Not started |
| Swathi R | Business Analyst · Chennai HQ | Resignation | 14 Oct 2026 | 28 Nov 2026 | Short by 16 days | 3 | Review | Calculating |
| Manoj Kumar | Sr. Engineer · Pune | End of contract | — | 15 Dec 2026 | Not applicable | 2 | Yes | Not started |
| Lalitha S | Accounts Lead · Chennai HQ | Resignation | 1 Sep 2026 | 31 Oct 2026 | Served | 4 | Yes | Awaiting approval |

## Forms

No form is drawn in `Exits.dc.html`. A separation is recorded from the employee's profile.

### Profile › Separation: "Submit resignation" / "Initiate separation" (`Profile.dc.html` L2694-2696)

- Entry: employee button "Submit resignation" (send icon, ghost); hr or superadmin button "Initiate separation" (undo icon, primary). Manager, payroll and admin see no button (L2674-2676).
- Title "Submit resignation" (employee) or "Initiate separation" (HR); sub "Sent to Karthik Raman with a copy to HR" (employee) or "Recorded in the audit log" (HR).
- Fields (kit drawer: four fields → centred 480px modal for the employee; five → 520px right-hand drawer for HR):
  1. HR only: "Separation type" * segmented, options "Resignation", "Termination", "Retirement", "End of contract", "Absconding", "Medical", "Death"; preset "Resignation".
  2. "Proposed last working day" * date.
  3. "Reason" * segmented: "Career growth", "Higher studies", "Relocation", "Personal", "Other"; preset "Career growth".
  4. "Message to your manager" (employee) or "Notes" (HR), multi-line, optional.
  5. "Request notice period buyout" switch, optional.
- Validation, after a submit attempt only: "{Label} is required." ("Separation type is required.", "Proposed last working day is required.", "Reason is required."). Nothing else is checked (date in the past, date before the notice period ends, buyout rules).
- Footer text "Notice period is 60 days as per the appointment letter. Leave isn't allowed during notice."; save "Submit resignation" or "Start separation".
- Submit toast: loading "Submitting resignation…" or "Starting separation…"; success "Resignation submitted" or "Separation started" / "Karthik Raman and HR have been notified. Track the steps on this tab."

### Profile › Separation pane (L1636-1673, L2668-2680)

- Status card: title "No separation in progress" or "Resignation submitted · awaiting manager acceptance"; text (none, employee) "You're an active, confirmed employee. If you decide to resign, submit it here so your manager and HR are notified and the exit steps are tracked.", (none, others) "Divya is an active, confirmed employee. HR can record a resignation or start another type of separation here.", (in progress) "Proposed last working day {date or 31 Jan 2027}. Reason: {reason}. Karthik Raman and Priya Venkatesh (HR) have been notified."
- When one is in progress, every role sees "Withdraw resignation" (undo): clears it, toast "Resignation withdrawn" / "Your manager and HR have been notified."
- Steps card "How separation works" / "Separation progress", six numbered steps: "Resignation submitted" ("Written resignation to your manager, copy to HR"); "Manager acceptance" ("Karthik Raman reviews and agrees the last working day"); "Notice period & handover" ("60 days · leave not allowed during notice"); "Exit clearance" ("IT assets, finance dues, documents and No Dues certificate"); "Exit interview" ("A short conversation with HR"); "Full & final settlement" ("Final pay, relieving and experience letters"). After submission step 1 is done and step 2 is current; nothing advances it.
- "Separation terms": "Notice period" "60 days (appointment letter)"; "Notice buyout" "Possible with HR approval"; "Leave during notice" "Not allowed; extends notice"; "Assets to return" "4 items"; link "Read Employee Termination policy" (Handbook).
- "Exit clearance" checklist (static, never ticked): "Return laptop, monitor and headset" IT; "Settle salary advance or loan balance" Finance; "Hand over documents and project access" Manager; "No Dues certificate signed" Manager.

## Record sheet (exit case, L2358-2367)

- Right-hand sheet (480px). Head: 36px avatar, title = employee name, status chip "Completed" (ok) when F&F is Paid, else "In progress" (info); meta "{role} • {type} • [LWD {date}]" (chip); close button; actions row; tabs "Clearance", "Exit interview", "Full & final" (no counts); footer nav "Previous"/"Next" with neighbouring names ("Start of list"/"End of list"; Alt+↑/↓ also move; Esc closes). A code "EXT-{2400 + id}" is built (L2363) but not shown.
- Actions (L2359-2362), the same for hr, payroll and superadmin, first match wins:
  1. F&F Paid → "Relieving letter" (download, ghost): toast loading "Preparing letters…", success "Relieving and experience letters ready" with "Download".
  2. Clearance below 4 → "Remind teams" (mail, ghost): toast "Reminder sent to pending teams"; and "Mark next team cleared" (check, primary): cleared + 1, and F&F becomes "Calculating" when it reaches 4; toast "Clearance updated" / "{n} of 4 teams cleared".
  3. F&F Awaiting approval → "Approve F&F" (check, primary): toast loading "Approving settlement…", then F&F becomes Paid, success "F&F approved · {net payable}" / "Paid with the next bank file. Relieving letter can now be issued."
  4. Otherwise (all cleared, F&F Not started or Calculating) → "Send for approval" (send, primary): F&F becomes Awaiting approval, toast "Sent to payroll for approval".

### Clearance tab (L2365)

Steps list, one row per team, in this fixed order:

| Team | Sub-text |
|---|---|
| IT | "Laptop, accessories and access revoked" |
| Finance | "Advances, loans and expense claims" |
| Manager | "Handover and project access" |
| HR | "No Dues certificate and exit interview" |

Team n is done (success tick) when cleared > n, current (warning, pause icon, surface-2 row) when cleared = n, otherwise todo (muted, dashed). No date, person, comment or item-level checklist per team. Teams can only be cleared in order and only from this sheet.

### Exit interview tab (L2366)

Key-values titled "Exit interview": "Interview date" (date or "Not scheduled yet"); "Notice served" (notice text); "Fit to rehire" (value or "Not decided"); "HR notes" (notes or "—"). Header button:
- no date → "Schedule interview": sets "9 Dec 2026", toast "Exit interview scheduled" / "9 Dec 2026, 4 PM with Priya Venkatesh". No date or interviewer picker.
- date set → "Change rehire status": cycles Yes → No → Review → Yes (empty → Yes), toast "Fit to rehire: {value}" / "Shown to recruiters if this person applies again." No reason asked; notes cannot be edited.

### Full & final tab (L2349-2351, L2367)

- If leave balance > 0: alert (neutral) "Leave encashment not applicable" / "As per handbook 7.11, unused leave isn't encashed when relieving."
- Key-values titled "Settlement", always these six lines in this order, then "Net payable". Amounts are Indian-grouped "₹" without decimals; negatives use "−₹" (U+2212). Zero lines are still shown as "₹0".

| Line label (verbatim) | Sign | Script rule (sample, not a rule) |
|---|---|---|
| "Salary for {days} days worked" | + | gross ÷ 30 × days |
| "Leave encashment ({n} days)" | 0 | always 0 |
| "Notice period shortfall ({n} days)" | − | −(gross ÷ 30 × shortfall days) |
| "Salary advance recovery" | − | −advance |
| "Gratuity" or "Gratuity (fixed-term, {years} years pro rata)" | + | if eligible flag: round(15 ÷ 26 × basic × years); permanent uses whole years, fixed-term the decimal years; else 0 |
| "Income tax on settlement (estimate)" | − | −round(8% × max(0, salary + gratuity + shortfall)) |
| "Net payable" | = | sum of the lines |

- Sample results: Kavya Iyer ₹5,600 / ₹0 / ₹0 / ₹0 / ₹0 / −₹448 → ₹5,152; Rohan Das ₹1,07,467 / ₹0 / ₹0 / ₹0 / ₹0 / −₹8,597 → ₹98,870; Swathi R ₹85,867 / ₹0 / −₹49,067 / −₹23,000 / ₹0 / −₹2,944 → ₹10,856; Manoj Kumar ₹60,000 / ₹0 / ₹0 / ₹0 / ₹51,923 (fixed-term, 1.5 years) / −₹8,954 → ₹1,02,969 (no alert: 0 leave days); Lalitha S ₹1,44,667 / ₹0 / ₹0 / ₹0 / ₹2,42,308 (6 whole years of 6.2) / −₹30,958 → ₹3,56,017.
- No edit, override, add-line, recompute, reject or send-back action; no earnings/deductions subtotals; no payslip preview. Lines not drawn: notice pay in lieu, bonus, PF, ESI, professional tax, loans other than the salary advance, pending reimbursements, asset recovery.

## Lifecycle and rules applied by the script

- Separation types: six in the filter (Resignation, Termination, Retirement, End of contract, Absconding, Medical); the type does not change any rule in the script.
- Case state: "In progress" until F&F is Paid, then "Completed". No withdrawn, cancelled, on-hold or exited state on this page.
- Clearance: 0 → 4 teams, in order IT, Finance, Manager, HR, by "Mark next team cleared".
- F&F status: Not started → (fourth team cleared) Calculating → "Send for approval" → Awaiting approval → "Approve F&F" → Paid. Approval and payment are one step ("Paid with the next bank file"). The KPI says "Payroll to approve" and the toast "Sent to payroll for approval", but nothing restricts approval to payroll, and the same person can send and approve.
- Letters: relieving and experience letters only once F&F is Paid ("Relieving letter can now be issued.").
- Employee side (Profile): Resignation submitted → Manager acceptance → Notice period & handover → Exit clearance → Exit interview → Full & final settlement. Only the first step can happen; no acceptance action exists in Profile, Approvals or Exits, and a new resignation does not appear in the Exits table.
- Related elsewhere in the export: notification templates "Resignation acknowledged" ("When a resignation is accepted"), "Relieving letter" ("After full & final settlement is paid") and "Asset return reminder" ("Your full & final settlement is processed after all assets are returned.") in `Integrations.dc.html` L2267-2268, L2280; templates "Final settlement payslip", "Relieving letter" and "Experience letter" in `PayrollSettings.dc.html` L2714, L2796-2797, L2802; off-cycle run "For bonus, full & final settlement or corrections outside the monthly run." in `Payroll.dc.html` L1616; master list "Separation types" (7, with Death) in `Organisation.dc.html` L2438; HR dashboard KPI "Exits · Nov" "Last working day in November 2026" (`HRDashboard.dc.html` L1552); asset recovery "Recovery requested … exit clearance" (`Assets.dc.html` L1576-1580).

## Responsive behaviour

- Table keeps its 1180px minimum and scrolls sideways; the header row scroll syncs with the body. KPI strip reflows (`auto-fit`, min 180px).
- Card view: `auto-fill` columns of at least 260px (L315); the ≤1100px and ≤640px rules (L385-386) apply only to employee cards or edge tables, not to these plain cards.
- ≤900px: app shell stacks (sidebar on top), sticky offsets change (L204, L364).
- ≤720px: toolbar search full width, status segment loses its margin (L162).
- Sheet: 480px, capped at `calc(100% - 24px)`. Profile Separation pane: two columns, one column at ≤980px (`[data-pgrid]`, Profile CSS).
- Reduced motion turns animations off (L235).

## Illustrative constants (not approved; BR-EXT-001 and BR-GRT-001 open)

- Salary per day = gross ÷ 30; shortfall recovery on gross ÷ 30 a day; tax estimate flat 8%; gratuity 15 ÷ 26 × basic × years (whole years for permanent, decimal years pro rata for fixed-term); leave encashment always 0, quoting handbook 7.11.
- Notice: "60 days (appointment letter)"; "Possible with HR approval" buyout; "Not allowed; extends notice" leave during notice; "Assets to return" "4 items".
- Fixed KPIs: "Leaving this month" 2 "By 31 Dec"; attrition "11.4%", "Down from 13.1%"; nav badges hr 3, payroll 2.
- Interview "9 Dec 2026, 4 PM with Priya Venkatesh"; Profile default last working day "31 Jan 2027".
- Sample pay data (L2331-2335): basic/gross ₹28,000/₹56,000, ₹52,000/₹1,04,000, ₹46,000/₹92,000, ₹60,000/₹1,20,000, ₹70,000/₹1,40,000; days worked 3, 31, 28, 15, 31; leave days 6, 9, 4, 0, 12; advance ₹23,000 (Swathi); gratuity eligible Manoj (fixed-term, 1.5 years) and Lalitha (6.2 years); shortfall 16 days (Swathi).
- People: Kavya Iyer, Rohan Das, Swathi R, Manoj Kumar, Lalitha S (leavers), Divya Natarajan (profile), Karthik Raman (manager), Priya Venkatesh (HR): fictional sample data. Ids EXT-2401 to EXT-2405.

## Inconsistencies and open questions

- Roles: hr, payroll and superadmin get identical actions, so HR can approve F&F and payroll can clear teams and change rehire status. The permission matrix (L78) gives employee "V o", people_manager "E t (manager clearance)", hr "V C E b", payroll "V E b (Blocked: settlement)", it_admin "E b (IT clearance)" and org_admin nothing; the design gives managers and IT admins no clearance surface (Exits is not in their nav, and their stored role falls back to the hr view), and lets the platform role see tenant exit data. Who may approve F&F, and whether the sender may approve, is not specified (BR-APR-001; matrix principle 6, "Nobody approves their own request").
- Clearance teams: the design has IT, Finance, Manager, HR; PRD HR-010 and base `hr.md` L40 have IT, Admin, Finance, Manager. Profile's checklist has IT, Finance, Manager, Manager (No Dues "signed" by Manager, matching handbook 6.3), while the Exits HR step owns the No Dues certificate. Clearance is strictly sequential, with no per-team owner, date or comment.
- Separation types: six in the Exits filter; seven, with "Death", in the Profile form, the Organisation master and base `hr.md` L38. Reasons in the HR form are resignation reasons for every type, including Termination and Death.
- Leave encashment: drawn as a "₹0" line plus a "not applicable" alert, and the alert appears only when leave days > 0; base `hr.md` L44 says show "Not offered", never ₹0, and the PayrollSettings final payslip prints "Not offered (handbook 7.11)". The research (§ 0, § 3) records the conflict with statute.
- Gratuity: when not eligible it shows "₹0" here but "Not eligible (under 5 years)" on the PayrollSettings final payslip; eligibility comes from a stored flag, not from the 5-year rule `hr.md` L43 states; the base is basic, not the BR-GRT-001 default.
- Tax: a flat 8% "estimate" on salary + gratuity − shortfall, with no exemption and no TDS method; PRD HR-011 says "TDS". Notice pay in lieu (PRD "notice pay or recovery") has no line. Shortfall uses gross ÷ 30, the handbook says "CTC pay".
- Payment: "Approve F&F" marks the case Paid at once while the toast says it will be paid "with the next bank file"; no link to the off-cycle run (`Payroll.dc.html` L1616) or to the final settlement payslip; the PayrollSettings template says "Paid within 45 days of the last working day, after clearance.", against the two working days in research § 1.2.
- Entry points: "Record separation" only points to the profile; a resignation submitted on the profile never appears here, and "Manager acceptance" has no action anywhere. "Withdraw resignation" is shown to every role, labelled "resignation" even for an HR-initiated termination, and deletes rather than records.
- Access: AUTH-013 (sign-in ends on the last working day) and the matrix row "Users: enable/disable sign-in" (hr "E b (disable on exit)", L83) have no control or indicator on this page.
- Data: "Leaving this month" and attrition are fixed values; nav badges (3, 2) do not match the KPIs (4 in progress, 1 awaiting approval); Swathi's last working day is past while her case is open; the rehire filter says "Not decided" where the cell shows "—"; "Shown to recruiters" implies a recruiting link that does not exist; the EXT code is never displayed.
- Not determinable from the file: who records the notice status and shortfall days; how days worked, leave balance, advances and gratuity eligibility are sourced; partial or disputed settlements; F&F payment mode (Profile bank tab: "Cheque or cash" "Only with HR approval for full & final settlement", L2623); documents beyond the two letters (No Dues certificate, Form 16, PF transfer); notifications to the leaver; audit trail.
