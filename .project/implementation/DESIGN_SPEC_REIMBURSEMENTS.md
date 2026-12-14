# Reimbursements: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/Reimbursements.dc.html`, 2,374 lines), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv`): row 05-03 "Team reimbursement claims" (people_manager / project_manager, notes `06-modules/approvals.md`), row 08-12 "Reimbursements (employee)" (all roles) and row 08-13 "Reimbursements (payroll verification)" (payroll), all on `/reimbursements`, all pointing at this one file; candidate notes `06-modules/payroll.md` § Reimbursements (L134-138) and `06-modules/approvals.md` (pipeline table L25-35, Team claims L40-42). One file holds three views chosen by role (`shared:["employee","manager","hr","payroll","admin","superadmin"]`, L2296): employee (default; also hr and admin), manager (tabs "Team claims" / "My claims"), payroll (also superadmin; tabs "To verify" / "All claims" / "Policy").

Every claim type, limit, amount, period, deadline, date, approver and name in the design is illustrative, not approved: business rule BR-CLM-001 (types, limits, bill requirements, tax treatment) is open, and the approval chain is BR-APR-001 (open); candidate `approvals.md` L23 says none of its chains is approved. A build must take each from data or from configurable, versioned provisional defaults with their source, and label sample data (X-32). See "Illustrative constants" at the end.

## Anchors

- Page `.ac-page` L1030; support-view banner L1031; header card `.ig-hcard.hk-head` L1032-1048 (title L1035, subtitle L1036, actions L1038-1043, KPI strip `.hk-stats` L1044, header tabs `.ac-tabs` L1045-1048).
- "Your tax-free benefits" panel (`showLimits`) L1049-1060 (cards `.rbcard` L1053-1057).
- Policy note (`isPolicy`) L1061-1063.
- Table box `.tbox` L1064-1361: toolbar L1066-1093 (search L1068, Filter L1069-1071, Sort L1072-1074, Group L1075-1077, status segment L1079-1085, table/card toggle L1086-1091); filter chips L1094-1106; header row L1108-1117; popovers (filter/sort/group) L1118-1148; selection bar L1149-1170; card view L1171-1313 (empty state L1311); table rows L1314-1353 (group header L1318-1325, cell types L1331-1345, empty state L1350); footer L1354-1360.
- Form drawer/modal L1365-1429 (fields L1381-1419, note L1420, footer L1422-1426).
- Record sheet L1430-1585 (head L1434-1455, alert L1458-1464, steps L1476-1486, kv L1499-1506, previous/next nav L1579-1582). Toast L1636-1662.
- CSS: KPI strip L652-656, L690; benefit grid `.rbgrid`/`.rbcard` L845-848; media queries L162, L204, L326, L341, L364, L385-386, L848; reduced motion L235.
- Script: `toastRun` L1972-1984; `flash` L1985-1988; `TONE` L1990-1991; cells `C` L1998-2019; `kpi` L2023-2025; `acts` L2026-2032; `tableVals` L2033-2159 (footer "Showing n of N" L2146, kit bulk "Export selected"/"Copy names" L2156-2157); `drawerVals` L2160-2195 (required message L2166, modal rule L2181, widths L2186); `sheetVals` L2196-2211; `alertSec` L2237; `stepsSec` L2244-2245; `kvSec` L2258; `openDrawer` L2259; `fmt` L2271; data `FBP` L2276-2279, `TYPES` L2280, `CL` L2281-2291, `ST` L2292.
- `class Component` L2293-2370: role and tabs L2297-2303; benefit cards L2307-2309; payroll KPIs/actions L2311-2314; manager L2315-2318; employee L2319-2323; filters L2324; lists per tab L2326; policy table L2327-2332; claims table L2334-2344; sheet L2346-2355; claim form L2356-2365; policy form L2366-2367.

## Shared frame

- Header card as in the kit: h1 "Reimbursements" (24/32, 600); subtitle (all roles) "Claim money you spent on work, and use your tax-free benefits with bills. Approved claims are paid with the next salary." (L1036). Buttons 32px; primary 14px padding/600; ghost card bg, border-strong, 12px/500.
- Breadcrumbs: employee "My records › Reimbursements"; payroll "Payroll › Reimbursements" (L2298); manager "Team › Claims" (L2299).
- KPI strip: grid `repeat(auto-fit,minmax(180px,1fr))`, 4 cells; tone from `kpi()` (L2023): error colour → err, warning → warn, success → ok, else info if label/value has "₹", "pay", "amount", "cost" or "value", else pri.
- Header tabs (payroll and manager only, L2300): payroll "To verify" (checksq icon), "All claims" (claim), "Policy" (scale); manager "Team claims" (team), "My claims" (claim). First tab is the default. Switching shows a 360ms loading state on the tab (L2264). No counts on header tabs.
- Statuses and tones (`ST`, L2292): Submitted info; Approved pri; Verified warn; Paid ok; Rejected err. Badges 22px, 4px radius, 12px/600 with a 6px dot (L1333).

## Employee view (also hr, admin, and the manager's "My claims" tab)

KPIs (L2321), computed over the claims of "Divya Natarajan":

| Label | Value (sample) | Sub-text | Tone |
|---|---|---|---|
| Claimed this year | sum of own claims + 38,400 = ₹51,610 | "{own count + 14} claims" = "19 claims" | info |
| Waiting for approval | sum of Submitted = ₹6,840 | "{n} claim" = "1 claim" (no plural) | warn |
| Paid with salary | sum of Paid + Approved + 34,050 = ₹39,000 | "Next credit: 31 Dec" | info |
| Tax-free balance left | Σ max(0, limit − used) = ₹44,050 | "Use by 15 Mar 2027" | ok |

Action: "New claim" (primary, plus) opens the claim form preset to type "Client travel", bill on (L2310).

### "Your tax-free benefits · Tax Year 2026–27" (L1049-1060)

- Card (10px radius, 18px 20px, 14px gap). Heading row: h2 "Your tax-free benefits · Tax Year 2026–27" (15px/600) and right-hand note (12px muted) "Claim with bills by 15 Mar 2027 · unclaimed amounts are paid in March and taxed".
- `.rbgrid`: 4 equal columns, gap 12px; 2 columns at ≤1100px; no further step (stays 2 columns on phones).
- Each card is a button `.rbcard` (14px padding, 12px radius, border; hover border-strong plus shadow), aria-label "Claim {name}, {left} left". Content: 32px icon chip (9px radius, tone bg/fg), name (13px/600), rule (11px muted); 6px bar (surface-2) filled to pct, colour c2, warning when pct ≥ 90; line "{used} of {limit}" (12px fg-2) left and "{left} left" (600) right.
- pct = min(100, round(used / limit × 100)); left = max(0, limit − used); used = seeded used + amounts submitted in this session (L2307).
- Click opens the claim form preset to that type, bill on (L2309).
- Cards (L2276-2279): "Fuel & vehicle upkeep", "₹1,600 a month · fuel and service bills", ₹12,800 of ₹19,200, ₹6,400 left, 67% (info tone, fuel icon); "Phone & internet", "₹1,000 a month · postpaid or broadband bills", ₹8,000 of ₹12,000, ₹4,000 left, 67% (primary tone, phone); "Leave travel (LTA)", "Domestic travel · 2 trips in 4 years", ₹0 of ₹30,000, ₹30,000 left, 0% (success tone, plane); "Books & learning", "Books, journals, online courses", ₹2,350 of ₹6,000, ₹3,650 left, 39% (warning tone chip, book).

### Claims table, "mine" (L2334-2344)

- Toolbar: search (placeholder "Search claims", 250px; matches id, person, type, note); "Filter" (fields "Type" with the 10 types and "Status" with Submitted, Approved, Verified, Paid, Rejected; values show counts; chips "Type is X" with is/is not flip and "Clear all"); "Sort" (any column except the button; numeric, "d Mon yyyy" date or text compare; ↑/↓); "Group" (No grouping, Type, Status); status segment (aria "Status") "All", "In progress", "Paid", "Rejected" each with count; table/card view toggle (remembered per table).
- "In progress" = Submitted, Approved or Verified; "Paid" = Paid; "Rejected" = Rejected. Sample counts 5 / 2 / 2 / 1.
- Columns (min width 1000px, scrolls sideways): Claim `minmax(240px,2fr)` ("{type} · {id}" with the note as 12px muted sub-line); Date 110px; Amount 110px right (600, Indian-grouped ₹, no decimals); Bill 70px badge "Yes" (ok) or "Missing" (err); Status 110px badge; action 100px "Open" (aria "Open {id}") opens the record sheet. Not selectable.
- Footer "Showing {n} of {N}" with previous/next page buttons (previous disabled). Empty state "Nothing matches" / "Try a different filter or search." No "no claims yet" empty state is drawn.
- Rows (L2282-2286): RC-2611 Client travel, 24 Nov 2026, ₹6,840, "Chennai → Bengaluru train + cab, Kaveri Retail workshop", POS Modernisation, Submitted; RC-2604 Phone & internet, 10 Nov 2026, ₹1,000, "ACT Fibernet · October bill", Approved (paid "Nov 2026 payroll"); RC-2588 Fuel & vehicle upkeep, 2 Nov 2026, ₹1,600, "Indian Oil · 3 bills", Paid (Nov 2026 payroll); RC-2551 Meals on client visits, 18 Oct 2026, ₹1,420, "Team lunch with Kaveri IT team", POS Modernisation, Rejected (why "Client entertainment needs pre-approval from the delivery head."); RC-2540 Books & learning, 12 Oct 2026, ₹2,350, "Designing Data-Intensive Applications + Udemy course", Paid (Oct 2026 payroll). All have bills.

## Manager view, "Team claims" tab (L2315-2318)

- KPIs: "Waiting for you" "{count of Submitted, not Divya}" "{sum} in total" (warn; sample 3, ₹22,040); "Approved this month" "₹42,180" "18 claims" (info); "Billable to clients" "₹31,560" "Tagged to client projects" (info); "Avg. approval time" "1.4 days" "Target: 2 working days" (ok). Action "New claim" (as employee).
- No benefits panel. Table "Claims" (min 1180px) as above plus a leading Employee column `minmax(190px,1.3fr)` (30px avatar, name linking to the profile); rows are every claim not by Divya Natarajan (5 rows, any status); no status segment; rows selectable (checkbox column 20px, "Select all").
- Row action: Submitted → "Approve" (aria "Approve {id}") sets Approved, toast "{id} approved" / "{amount} sent to payroll."; otherwise "Open".
- Bulk (selection bar): "Approve" (primary) sets every selected row to Approved (no status check), toast "{n} claims approved" / "Sent to payroll for verification."; "More" holds "Export selected" (toast "Exporting {n} rows…" → "{n} rows exported" / "export.csv is ready", "Download") and "Copy names" ("Copied {n} names").
- Reject only from the record sheet (below). Team rows (L2287-2291): Arjun Subramanian RC-2615 Local conveyance 27 Nov 2026 ₹740 "Office → Kaveri HQ and back, 3 days" POS Modernisation Submitted; Farhan Ahmed RC-2617 Certification fee 25 Nov 2026 ₹12,400 "AWS Solutions Architect Associate exam" Submitted; Vignesh Murugan RC-2619 Hotel stay 21 Nov 2026 ₹8,900 "2 nights, Bengaluru · Kaveri workshop" POS Modernisation Submitted, bill Missing; Sneha Pillai RC-2598 Phone & internet 8 Nov 2026 ₹999 "Airtel postpaid" Approved (Nov 2026 payroll); Meena Krishnan RC-2590 Client travel 5 Nov 2026 ₹15,200 "Flight Coimbatore → Hyderabad, Meridian UAT" Claims Portal Verified.
- "My claims" tab renders the employee view (benefits panel, employee KPIs, "mine" table) with Divya Natarajan's data, not the manager's own.

## Payroll view (L2311-2314)

- KPIs: "Waiting for payroll" "{count of Approved}" "{sum} approved by managers" (warn; sample 2, ₹1,999); "Verified for December" "{sum of Verified}" "Added to the next payroll run" (info; ₹15,200); "Paid this year" "₹18,42,600" "1,214 claims" (info); "Missing bills" "{count with no bill and not Rejected}" "Can't be paid tax-free" (err; 1).
- Action "Export claims" (ghost, download): toast loading "Exporting…", success "Reimbursements_Nov2026.xlsx is ready" with "Download".
- "To verify" tab: rows with status Approved or Verified (sample 3), Employee column, selectable. Row action: Approved → "Verify" (aria "Verify {id}") sets Verified, toast "{id} verified" / "Paid with the December salary."; else "Open". Bulk "Verify for payroll" (primary) sets every selected row Verified, toast "{n} claims verified" / "They'll be paid with the December salary." No reject or send-back action for payroll; no "mark paid" action.
- "All claims" tab: all 10 claims, Employee column, not selectable, "Open" only (Approve/Verify buttons only appear on their own tabs).
- "Policy" tab: info note (L1062, `role="note"`, info-soft) "Tax-free benefits are part of each person's CTC and are paid only against bills. Business expenses are paid at actuals after the manager approves. Limits apply from the next claim." Then table "Claim types" (min 1000px, no card view, search "Search claim types", Sort only; no filters) grouped into collapsible groups "Tax-free benefits (part of CTC)" (4) and "Business expenses (paid at actuals)" (5). Columns: Claim type `minmax(190px,1.3fr)` (600); Limit `minmax(200px,1.4fr)`; Proof needed `minmax(180px,1.2fr)`; Approved by 150px; action 90px "Edit" (aria "Edit {type}"). Footer "Showing 9 of 9". Rows (L2328-2329):

| Claim type | Group | Limit | Proof needed | Approved by |
|---|---|---|---|---|
| Fuel & vehicle upkeep | Tax-free | ₹1,600 / month | Fuel or service bills | Payroll |
| Phone & internet | Tax-free | ₹1,000 / month | Bill in employee's name | Payroll |
| Leave travel (LTA) | Tax-free | ₹30,000 / year · 2 trips in 4 years | Tickets and boarding passes | Payroll |
| Books & learning | Tax-free | ₹6,000 / year | Invoice | Payroll |
| Client travel | Business | Actuals · economy air above 500 km | Tickets, cab receipts | Manager, then payroll |
| Local conveyance | Business | ₹8 / km for own vehicle | Trip log | Manager, then payroll |
| Hotel stay | Business | ₹4,500 / night metro · ₹3,000 others | Hotel invoice | Manager, then payroll |
| Meals on client visits | Business | ₹600 / day | Restaurant bill | Manager, then payroll |
| Certification fee | Business | Actuals · pre-approved certifications | Exam receipt and certificate | L&D, then payroll |

"Other business expense" is a claim type in the form but has no policy row.

## Claim form ("New reimbursement claim", L2358-2365)

- Six fields, so the kit renders a right-hand side drawer (520px, full height minus 24px, 12px margin, 16px radius) over a scrim; Esc, scrim and close button dismiss it (L2181-2186). Body is a 2-column grid (gap 16px 12px).
- Title "New reimbursement claim"; sub "Goes to Karthik Raman, then payroll" (same for every type).
- Fields (labels 13px/600, required " *" in error colour, inputs 38px, 8px radius, surface-2):
  1. "Claim type" * segmented radiogroup, full width, the 10 `TYPES` (L2280).
  2. "Expense date" * date input, half width.
  3. "Amount" * number input, half width, "₹" as right-hand suffix, step "any".
  4. "What was it for?" * text input (single line), placeholder "e.g. Cab to Kaveri HQ for sprint review".
  5. "Client project (if billable)" segmented, optional: "Not billable", "POS Modernisation", "Claims Portal", "Warehouse App" (none preselected).
  6. "Attach bill or receipt" switch row (`role="switch"`). This is an on/off flag only: no file picker, file type, size or preview is drawn anywhere. Preset on from every entry point.
- Validation, shown only after a submit attempt, under the field in error colour with `role="alert"` (border turns error): empty required → "{Label} is required." ("Claim type is required.", "Expense date is required.", "Amount is required.", "What was it for? is required."). For the four tax-free types only (L2360-2362): amount > remaining annual balance → "Only {₹left} of your {benefit name} limit is left this year."; bill off → "Tax-free benefits need a bill." Business expenses have no limit or bill check. Not checked: amount > 0, future or old expense dates, the 15 Mar deadline, monthly caps, LTA trips, per-night/per-day/per-km limits, duplicate claims.
- Footer (glass): left text "Claims approved by the 25th are paid with that month's salary."; "Cancel" (ghost); "Submit claim" (primary, check icon).
- Submit: toast loading "Submitting claim…", success "Claim submitted · {₹amount}" / "Karthik Raman will review it. You'll be notified at each step." The new claim gets id "RC-{2620 + count}", status Submitted, project blank if "Not billable", bill flag; tax-free amounts are added to that benefit's used total.

## Policy form ("Edit claim type", L2366-2367)

Three fields, so a centred modal (480px, max-height 86vh). Title "Edit claim type"; sub "Applies to claims submitted from today". Fields "Claim type" * (text, preset), "Limit" * (free text, preset with the limit string), "Bill required" (switch, not preset). Save label "Save"; toasts "Saving…" → "{type} updated". The data does not change. No add-type, delete, approver, category, tax-treatment or effective-date field.

## Record sheet (claim detail, L2346-2355)

- Right-hand sheet (480px). Head: 36px icon tile (claim icon), title = claim type, status badge (tone), meta "{employee} • {date} • [amount chip]"; close button; actions row; single tab "Details"; footer nav "Previous"/"Next" with neighbouring claim types (Alt+↑/↓ also move; Esc closes).
- Actions (L2348-2350): owner (Divya), Submitted, not payroll, not the team tab → "Withdraw" (undo icon) removes the claim and closes, toast "{id} withdrawn". Manager, Submitted, someone else's claim → "Reject" (no reason asked; sets why "Rejected by Karthik Raman. Please add the missing details and claim again.", no toast) and "Approve" (primary; toast "{id} approved"). Payroll, Approved → "Verify for payroll" (primary; toast "{id} verified"). Otherwise none.
- Sections: if rejected, alert (err) "Rejected" + reason; if no bill, alert (warn) "Bill missing" / "Without a bill this can't be paid as a tax-free reimbursement." with button "Upload bill" for the owner only (sets the bill flag; no picker, no toast). Then "Claim" key-values: "Amount"; "Expense date"; "Description"; "Client project" (or "Not billable"); "Bill" ("{id}_bill.pdf" or "Not attached"); "Paid in" (stored period, else "Dec 2026 payroll" when Verified, else "—").
- Timeline (steps): "Submitted" (employee, date); "Manager approval" ("Karthik Raman", or "Rejected"); "Payroll verification" ("Lakshmi Sundaram"); "Paid with salary" (stored period or "Next payroll run"). States (L2347): order Submitted 0, Approved 1, Verified 2, Paid 3; step n is done (success tick) when status index > n, current (warning, pause icon, surface-2 row) when equal, except Paid shows done; todo (muted, dashed) otherwise; Rejected → step 0 done, step 1 fail (error cross), rest todo.

## Lifecycle and rules applied by the script

- Statuses: Submitted → Approved (manager) → Verified (payroll; "Added to the next payroll run") → Paid (with salary). Side exits: Rejected (manager only, from Submitted); Withdraw (owner, Submitted only; deletes rather than marks). No transition to Paid is drawn: it is implied by the payroll run. No draft, returned, on-hold or partially-approved state.
- Approver: every claim, tax-free or business, goes through the manager (Karthik Raman) then payroll in the form sub, toasts and timeline; the policy table says tax-free types are approved by "Payroll" alone and certification by "L&D, then payroll".
- Payment: approved claims are paid with salary ("Approved claims are paid with the next salary"; "Claims approved by the 25th are paid with that month's salary"; verify toasts "Paid with the December salary"). No separate payout (bank transfer) is drawn.
- Tax: tax-free benefits need bills, are part of CTC, are claimed against an annual balance (12 × monthly for fuel and phone); "unclaimed amounts are paid in March and taxed"; a claim without a bill "can't be paid as a tax-free reimbursement" (implying it may be paid taxed; not specified). Business expenses are "paid at actuals"; their tax treatment is not specified.
- Billable: claims may be tagged to a client project; shown only in the sheet and the manager KPI "Billable to clients". No client re-billing flow.
- Balance: remaining = annual limit − seeded used − session submissions; only the annual balance is enforced, and pending or rejected claims are not distinguished in "used".

## Responsive behaviour

- ≤1100px: benefit cards 2 columns; card view of tables 2 columns (≤640px 1 column).
- ≤900px: app shell stacks (sidebar on top), sticky offsets change, selection bar centres (L326, L364).
- ≤720px: toolbar search full width, status segment loses its margin; selection-bar buttons become 32px icons; "More" link hidden (L162, L341).
- Tables keep their minimum width (1000px, 1180px with Employee) and scroll sideways; header row scroll syncs with the body. KPI strip reflows (`auto-fit`, min 180px). Reduced motion turns animations off (L235).

## Illustrative constants (not approved; BR-CLM-001 and BR-APR-001 open)

- Tax year "Tax Year 2026–27"; claim deadline "15 Mar 2027"; unclaimed balance paid "in March and taxed"; cut-off "approved by the 25th"; next credit "31 Dec"; "December salary", "Dec 2026 payroll"; export file "Reimbursements_Nov2026.xlsx".
- Tax-free limits: fuel ₹1,600/month (₹19,200/year, used ₹12,800); phone ₹1,000/month (₹12,000, used ₹8,000); LTA ₹30,000/year, domestic, 2 trips in 4 years (used ₹0); books ₹6,000/year (used ₹2,350). Warning at ≥ 90% used.
- Business limits: client travel actuals, economy air above 500 km; local conveyance ₹8/km own vehicle; hotel ₹4,500/night metro, ₹3,000 others; meals ₹600/day; certification actuals, pre-approved.
- Proofs: as in the policy table. Approvers: "Payroll", "Manager, then payroll", "L&D, then payroll".
- KPI offsets: +₹38,400 and +14 claims (claimed this year), +₹34,050 (paid with salary); manager ₹42,180 / 18 claims, ₹31,560 billable, 1.4 days, "Target: 2 working days"; payroll ₹18,42,600 / 1,214 claims.
- Projects: POS Modernisation, Claims Portal, Warehouse App; client names Kaveri Retail, Meridian.
- People: Divya Natarajan (employee), Karthik Raman (manager), Lakshmi Sundaram (payroll), and claimants Arjun Subramanian, Farhan Ahmed, Vignesh Murugan, Sneha Pillai, Meena Krishnan: fictional sample data. Claim ids RC-2540 to RC-2619; new ids from RC-2630.

## Inconsistencies and open questions

- Approval chain: the form sub ("Goes to Karthik Raman, then payroll"), toasts and timeline route every claim through the manager; the policy table says tax-free benefits are approved by "Payroll" only and certification by "L&D, then payroll" (no L&D step exists); candidate `approvals.md` L30-31 agrees with the policy table (tax-free: payroll verification only). Needs BR-APR-001.
- Policy timing: the policy note says "Limits apply from the next claim", the edit modal says "Applies to claims submitted from today".
- Bills: "Attach bill or receipt" and "Upload bill" are boolean flags; no upload, file rules or storage is designed. The "Bill missing" alert speaks of tax-free payment even on a business expense (RC-2619 hotel), and the "Missing bills" KPI says "Can't be paid tax-free" for it; the form does not require bills for business expenses although the policy lists proofs for each. Managers can approve a claim with a missing bill.
- Payment timing: RC-2604 is "Approved" yet already shows "Paid in: Nov 2026 payroll"; "Paid with salary" KPI counts Approved claims as paid; Verified claims are paid in "December" while the cut-off rule ("approved by the 25th") is not applied.
- Scope: "mine" is hard-coded to Divya Natarajan, so the manager's "My claims", HR and IT admin see her claims; the manager's team list contains every other employee (no direct-report filter) and claims at any status. HR and admin have no role-specific view (not specified).
- Bulk Approve/Verify apply to every selected row regardless of status (could move Verified back to Approved). Reject asks for no reason, although the kit's approvals pattern (candidate `approvals.md` L12) says "Reject needs a reason"; payroll cannot reject or return a claim.
- Withdraw deletes the claim; no "Withdrawn" status or audit trail. Status "Verified" uses the warning tone. "1 claim" is not pluralised. "What was it for? is required." reads oddly. New claims store the raw input date (not "d Mon yyyy").
- Limits: only the remaining annual balance is checked; monthly caps, LTA trip count, per-unit business limits, the 15 Mar deadline and pro-rating for joiners are not specified. "Other business expense" has no policy row. The policy edit form has no approver, category, tax or effective-date field.
- Candidate `payroll.md` L135-138 matches the cards, limits, the drawer's over-limit and no-bill blocks, and the payroll tabs "To verify / All claims / Policy". Candidate `approvals.md` L42 (manager KPIs and "My claims" tab) matches. Candidate says screens must label sample data (X-32); the HTML has none. X-32 wins.
- Not determinable from the file: tax treatment of business expenses and of bill-less claims; how verified claims reach the payroll run (the candidate run review lists "claims added", `payroll.md` L44); currency or foreign expenses; partial approval; notifications ("You'll be notified at each step" only); who may edit the policy (payroll tab only).
