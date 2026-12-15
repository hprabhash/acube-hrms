# Onboarding: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/Onboarding.dc.html`, 2,147 lines), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv`): row 03-04 "Onboarding pipeline" (`/hr/onboarding`, role hr, notes `06-modules/hr.md`; the candidate has no `hr.md`, so the base `design-2026-12-08/06-modules/hr.md` § Onboarding L24-34 applies), and row 16-03 "Account activation (new joiner)" (`Activate.dc.html`, `/activate`, superseded by 16-03-c1, X-26; not in this file). Candidate notes: `KNOWN-GAPS.md` L29 (B7, keep the stage board: "it is an HR pipeline, not project management"), `05-interactions/navigation-flows.md` L54 (hr nav "Onboarding (count)") and L94 (flow), `04-components/component-specifications.md` L42 (dynamic CTC hint). One file, two views chosen by header tab, not by role (`shared:["hr","admin","superadmin"]`, default role hr, L2102): "HR pipeline" (default) and "New joiner's view" (a preview of the joiner's own checklist as Rahul Menon). Only the hr nav lists "Onboarding" (badge 4, L1580); admin and superadmin reach the page but have no nav entry.

Every stage, checklist item, owner, due offset, date, count, CTC range, grade, branch, agenda time and name in the design is illustrative, not approved: PRD HR-006 (pipeline, DDR, Should, MVP) is "Proposed", and HR-007 (PF Form 11, nominations, tax regime, previous employer salary) is "Blocked" (UBD, Post-MVP) on payroll and tax decisions. `.project/BUSINESS_RULE_DECISIONS.md` has no onboarding row; L124 item (4) defers "joining date against positions … to the HR phase; no rule invented". A build must take each from data or from configurable, versioned provisional defaults with their source, and label sample data (X-32). See "Illustrative constants" at the end.

## Anchors

- Page `.ac-page` L1114; support-view banner L1115; header card `.ig-hcard.hk-head` L1116-1131 (title L1119, subtitle L1120, actions L1122-1127, header tabs `.ac-tabs` L1129-1130).
- HR view (`isHR`) L1132-1168: KPI strip as its own card `.pr-card.pr-stats` L1133; top row `.ob-top` L1134-1148 ("Joining calendar" L1135-1143, "Needs your attention" L1144-1147); "Pipeline" board L1149-1167 (column L1153-1164, card L1156-1161, empty L1163).
- New joiner's view (`isNew`) L1169-1189: checklist card L1171-1183 (welcome band and ring L1172-1175, groups L1177-1181, item L1179); "Your people" L1185; "Day one" L1186.
- Form drawer/modal L1193-1257 (fields L1210-1247, hint row L1244, error L1245, footer L1250-1254). Record sheet L1258-1413 (head L1262-1283, steps L1304-1314, kv L1327-1334, previous/next nav L1407-1410). Toast region L1463-1465.
- CSS: KPI strip L652-655, L672; onboarding `.ob-*` L692-741 (`.ob-top` L692-693, `.ob-day` grid L701, `.ob-board` L722-723, `.ob-card` L729-730, `.ob-blk` L737, `.ob-empty` L741); joiner view `.np21` L824, `.nprow` L826-827, `.npchk`/`.npbox`/`.nptxt` L830-835; media queries L162, L204, L326, L341, L693, L723, L842-843; reduced motion L235.
- Script: nav L1574-1590; `baseVals` L1655; `toastRun` L1800-1812; `flash` L1813-1816; `TONE` L1818-1819; `kpi` L1851-1853; `acts` L1854-1860; `drawerVals` L1988-2023 (required message L1994, modal rule L2009, widths L2014); `sheetVals` L2024-2039; `stepsSec` L2072-2073; `kvSec` L2086; `openDrawer` L2087; `tabsOf` L2089-2092 (360ms tab loading); data `NJ` L2094, `COLS` L2095, `CHECK` L2096-2098.
- `class Component` L2099-2143: tabs L2104; action L2106; KPIs L2107; per-person progress `EX` L2109; day maths and risk L2110-2114; board L2115-2120; calendar L2121-2122; attention list L2123-2125; joiner checklist L2126-2128; "Your people" L2129; sheet L2130-2135; add form L2136-2140.

## Shared frame

- Header card as in the kit: h1 "Onboarding" (24/32, 600); subtitle "New joiners from offer to day one: documents, IT setup, buddy and first-week plan." (L1120). Breadcrumbs "People › Onboarding" (L2102).
- Action (both tabs, every role, L2106): "Add new joiner" (primary, plus) opens the add form with Branch preset "Chennai HQ".
- Header tabs (L2104): "HR pipeline" (users icon) with count = joiners not in "Joined this week" (sample "5"); "New joiner's view" (user icon), no count. Default "HR pipeline". Switching shows a 360ms loading state on the tab (L2092).
- KPI strip only on "HR pipeline": grid `repeat(auto-fit,minmax(180px,1fr))`, 4 cells; tone from `kpi()` (L1851): error colour → err, warning → warn, success → ok, else info if label/value has "₹", "pay", "amount", "cost" or "value", else pri. Sub-text takes the given colour (warning, success) else muted.
- "Today" is fixed at 1 Dec 2026 in the day maths (L2111); months known are Dec 2026 and Jan 2027 only (`MO`, L2110).
- Stage colours (`COLS`, L2095): "Offer accepted" c4; "Documents" warning; "IT setup" c2; "Joined this week" success.
- Readiness pill (`RT`, L2114): "Joined" ok; "At risk" err; "Behind" warn; "On track" info. Rule (L2113): joined stage → Joined; else n = days to joining, pct = done/total; n ≤ 7 and pct < 0.8 → At risk; n ≤ 14 and pct < 0.5 → Behind; else On track.
- Countdown text `when()` (L2112): n < 0 "Joined {n}d ago"; 0 "Today"; 1 "Tomorrow"; else "In {n} days". Cards in the joined stage say "Joined {date}" instead.

## HR view, "HR pipeline" tab (hr, admin, superadmin)

KPIs (L2107, all hard-coded strings):

| Label | Value (sample) | Sub-text | Tone |
|---|---|---|---|
| Joining in December | 3 | "Next: 7 Dec · 2 people" | pri |
| Documents pending | 7 | "Across 3 joiners" (warning colour) | warn |
| IT setups due | 2 | "Laptops for 7 Dec" | pri |
| Avg time to ready | 6 days | "Offer accepted → all set" (success colour) | ok |

### "Joining calendar" (L1135-1143, data L2121-2122)

- Panel `.ob-panel` (14px radius); header h2 "Joining calendar" (15px/600), p "Who starts when, and whether they'll be ready" (12.5px muted), chip "Next 6 weeks" (static; no window is applied).
- Rows: every joiner not in "Joined this week", sorted by days to joining. Each row is a button (opens the record sheet), grid `44px minmax(0,1.3fr) minmax(120px,1fr) 104px`: date tile (44px, 10px radius, day 16px/700, month 10px uppercase; primary fill when n ≤ 7, else surface-2); name (13px/600) and role (12px muted), both ellipsed; "{done}/{total}" and countdown above a 5px bar filled to pct in the readiness colour; readiness pill (22px, 999px radius, 11.5px/600).
- Sample order: Rahul Menon 7 Dec 5/13 38% "In 6 days" At risk; Sneha Pillai 7 Dec 8/13 62% "In 6 days" At risk; Karan Shah 14 Dec 1/13 8% "In 13 days" Behind; Ananya Rao 4 Jan 0/13 0% "In 34 days" On track; Mohit Verma 11 Jan 3/13 23% "In 41 days" On track.
- No empty state is drawn for the calendar.

### "Needs your attention" (L1144-1147, data L2123-2125)

- Header h2 "Needs your attention", p "Things that will stop someone starting on time", count circle (error-soft, 12px/700) "4".
- Rows: 30px tone icon tile, title (13px/600), sub (12px muted), ghost button (28px). Hard-coded list, not derived from the checklist:
  1. err, alert: "Rahul Menon joins in 6 days" / "Release letter and PF Form 11 still missing" / "Remind".
  2. warn, laptop: "Sneha Pillai's laptop isn't imaged" / "IT task due 4 Dec · ThinkPad T14 reserved" / "Ping IT".
  3. warn, file: "Mohit Verma · certificates not attested" / "Asked on 24 Nov, no upload yet" / "Remind".
  4. info, user: "Karan Shah has no buddy" / "Joins 14 Dec · QA team" / "Assign".
- Toasts (flash, success, desc = the row's sub-text): "Remind" → "Reminder sent"; "Ping IT" → "IT has been pinged"; "Assign" → "Pick a buddy for Karan". Nothing changes; no picker opens. No empty state is drawn.

### "Pipeline" board (L1149-1167, data L2115-2120)

- Header h2 "Pipeline", p "Open a person to see their checklist, send a reminder or move them on". Board on surface-2, 4 columns, gap 12px.
- Column (`section`, aria-label = stage): 8px dot in the stage colour, stage name (13px/600), count pill. Empty column: dashed box "Nobody here".
- Card (button, opens the record sheet; hover border-strong and 1px lift): 34px avatar, name (600) and role (12px muted); three mini progress bars "Docs", "Payroll", "IT" each "{done}/{total}" with a 5px bar (success when complete, else the stage colour); optional blocker strip (warning-soft, warning icon, 12px) with a free-text note; dashed footer with a 20px manager avatar, manager first name and the countdown chip in the readiness tone.
- Sample (L2094, L2109): Offer accepted: Karan Shah "QA Engineer · Bengaluru" 14 Dec, Docs 1/4, Payroll 0/6, IT 0/3, manager Karthik; Ananya Rao "HR Executive · Chennai" 4 Jan, 0/4 0/6 0/3, Priya. Documents: Rahul Menon "Associate Engineer · Platform" 7 Dec, 2/4 2/6 1/3, blocker "Release letter and Form 11 pending", Karthik; Mohit Verma "Software Engineer · Pune" 11 Jan, 2/4 1/6 0/3, blocker "Education certificates not attested", Anitha. IT setup: Sneha Pillai "UX Designer · Design" 7 Dec, 4/4 3/6 1/3, blocker "Laptop not imaged yet", Anitha. Joined this week: Deepa Nair "Business Analyst · Chennai" 1 Dec, 4/4 4/6 1/3, "Joined 1 Dec".
- No drag and drop, filter, search, sort, table view or bulk action. Stage moves only from the sheet.

## New joiner's view tab (L1169-1189, data L2126-2129)

- Layout `.np21`: checklist card (1.6fr) and a right column (1fr) of two cards.
- Checklist card head (radial primary-soft glow): small "Welcome to ACube, Rahul"; h2 "Get ready for Monday, 7 December" (18px/650); p "Finish these before your first day. HR checks each item."; 72px progress ring (success stroke, 7px), centre text "{pct}%", `role="img"` aria-label "{pct}% complete". Sample 5 of 13 done = 38% (`age`, `edu`, `bank`, `emerg`, `mail` preset, L2126).
- Groups (11px/600 uppercase muted heading), items are buttons `role="checkbox"` with `aria-checked` (`.npchk`, 10px radius, 12px 14px padding; checked: surface-2 bg, success box with tick, title muted and struck through). Each item: title (500), sub (12px muted), owner on the right (12px muted). Items (`CHECK`, L2096-2098):

| Group | Key | Title | Sub-text | Owner |
|---|---|---|---|---|
| Documents (handbook 2.2) | age | Proof of age | Birth certificate, school leaving certificate or passport | You |
| | edu | Attested education certificates | Degree and mark sheets | You |
| | rel | Release letter from previous employer | If applicable | You |
| | ack | Acknowledge HR policies and Code of Conduct | Read the employee handbook | You |
| Payroll & personal | bank | Bank account and PAN | For salary credit and TDS | You |
| | uan | UAN (if you have one) | Carries your PF across employers | You |
| | f11 | PF declaration (Form 11) | Tells EPFO whether you were a PF member before · signed online | You |
| | nom | Nominations for PF, gratuity and insurance | Pick family members and their shares | You |
| | regime | Choose your tax regime | New regime is the default if you don't choose | You |
| | prev | Previous employer's salary this year | So TDS isn't short; upload Form 16 or payslips | You |
| | emerg | Emergency contact | Someone we can call | You |
| Before day one | laptop | Laptop imaged and tagged | ThinkPad T14 · ACU-LT-0188 | IT |
| | mail | Email and Teams account | rahul.menon@acubetechnologies.in | IT |

- Clicking toggles the item (the joiner can tick IT-owned items too). Ticking toasts "{title} done"; unticking is silent. No upload, form, signature, document picker, due date or HR verification state is drawn on any item; "HR checks each item" is text only.
- "Your people" (15px/600 heading): 36px avatars, name (600), role (12px muted): "Karthik Raman" "Your manager · Engineering Manager"; "Arjun Mehta" "Your buddy · first 90 days"; "Priya Venkatesh" "HR partner".
- "Day one" heading with right note "Mon 7 Dec"; ordered list, grid `56px 1fr`, time muted: "09:30" "Reception, Chennai HQ" / "Ask for Priya Venkatesh · bring your original ID"; "10:00" "HR induction" / "Policies, handbook, payroll and benefits"; "11:30" "Laptop and accounts" / "Suresh Babu sets up email, VPN and Jira"; "13:00" "Lunch with your team" / "Platform Engineering"; "14:30" "1:1 with Karthik Raman" / "Your first 30 days". Static; no editor for the agenda is drawn.
- The view is fixed to Rahul Menon; it is not the signed-in user's data, and no employee-role route to it exists in the nav.

## Add form ("Add a new joiner", L2136-2140)

- Seven fields, so the kit renders a right-hand side drawer (520px, full height minus 24px, 12px margin, 16px radius) over a scrim; Esc, scrim and close button dismiss it (L2009-2016). Body 2-column grid (gap 16px 12px).
- Title "Add a new joiner"; sub "They'll get a welcome email with their checklist".
- Fields (labels 13px/600, required " *" in error colour, inputs 38px, 8px radius, surface-2):
  1. "Full name" * text, full width.
  2. "Personal email" * email input, full width.
  3. "Position" * segmented radiogroup, full width: "Software Engineer · G2", "Senior Software Engineer · G3", "Tech Lead · G4", "QA Engineer · G2", "Engineering Manager · G5", "Office Assistant · G1", "Intern · G0".
  4. "Annual CTC offered" * number, half width, no suffix. Live hint row (12px muted, L2138-2139): no position → "Pick a position to see its salary template and range."; else "Template: {template} · range ₹{lo}L – ₹{hi}L", plus " · outside range, needs CFO approval" when CTC/1,00,000 is below lo or above hi, or " · within range" otherwise (only once a CTC is typed).
  5. "Joining date" * date, half width.
  6. "Branch" * segmented: "Chennai HQ" (preset), "Coimbatore", "Bengaluru", "Hyderabad", "Pune".
  7. "Reporting manager" * free text, full width (no person picker).
- Validation, shown only after a submit attempt, under the field in error colour with `role="alert"` (border turns error): empty required → "{Label} is required." ("Full name is required.", "Personal email is required.", "Position is required.", "Annual CTC offered is required.", "Joining date is required.", "Branch is required.", "Reporting manager is required."). Not checked: email format beyond the input type, duplicate person or email, past or far-future joining date, CTC > 0, CTC outside the range (hint only, does not block), manager existence, department, designation master, employment type, buddy.
- Footer (glass): no left text; "Cancel" (ghost); "Add and send welcome email" (primary, check icon).
- Submit: toast loading "Creating onboarding checklist…", success "{name} added" / "Welcome email sent to {email}. IT gets a laptop task 5 days before joining." The joiner is appended in "Offer accepted" with role "{position title} · {branch}", the raw date input, 0 of 13 done and the typed manager.

## Record sheet (joiner detail, L2130-2135)

- Right-hand sheet (480px). Head: 36px person avatar, title = name, status badge = stage name (tone ok for "Joined this week", warn for "Documents", info otherwise), meta "{role} • Joins {date} • [{done} of {total} done chip]"; close button; actions row; tabs "Checklist" / "Details"; footer nav "Previous"/"Next" with neighbouring names (Alt+↑/↓ also move; Esc closes). Record code "ONB-{3101 + index}" is built but not shown.
- Actions: stages 0-2 → "Send reminder" (mail; toast "Reminder sent to {first name}" / "Pending items listed in the email.") and "Move to next stage" (primary; moves one column right; toast "{name} moved to {next stage}"); joined stage → "Open profile" (link to `Profile.dc.html`). No move back, cancel, "did not join", edit or delete action.
- "Checklist" tab: steps, not the 13 items: "Offer accepted" (always done); "Documents verified" "Proof of age, certificates, release letter" (done past Documents, current at Documents, else todo); "IT setup" "Laptop, email, VPN" (done past IT, current at IT, else todo); "Day one" "Induction and team intro" (done only when joined, otherwise todo, never current). Step marks as the kit: done success tick, current warning pause on surface-2, todo muted dashed.
- "Details" tab: key-values "Joining": "Role", "Joining date", "Manager", "Buddy" ("Arjun Mehta" for everyone).

## Lifecycle and rules applied by the script

- Stages: Offer accepted → Documents → IT setup → Joined this week, forward one step at a time by HR from the sheet; nothing moves automatically when checklist items complete. No pre-offer, withdrawn, no-show, deferred-date or completed/archived state; "Joined this week" never ages out.
- Checklist: 13 items in three groups; 11 owned by the joiner ("You"), 2 by IT; owners HR, manager and buddy have none. Progress = items done / 13. The board splits progress into Docs /4, Payroll /6 and IT /3 (`EX`), which does not match the checklist's groups (4 / 7 / 2).
- Due dates: none per item. Implied offsets only in copy: IT laptop task "5 days before joining" (add toast); welcome email "One week before the joining date" and checklist reminder "3 days before joining if items are pending" (Integrations templates, below); readiness thresholds 7 and 14 days (L2113).
- Documents: proof of age, attested education certificates, release letter, Form 16 or payslips ("upload Form 16 or payslips"); the attention list says "no upload yet". No upload control, file type, size, verification or storage is drawn in this file.
- Who does what: HR adds the joiner, sends reminders, moves stages, pings IT, assigns a buddy (toast only); the joiner ticks items; IT images the laptop and creates accounts; CFO approval is mentioned for CTC outside range, with no step drawn.
- Account: the add form sends "a welcome email with their checklist" to the personal email; how this relates to the sign-in invitation is not shown here.
- Notifications (`Integrations.dc.html`, group "Onboarding & exit"): L2261 "Account invitation" ("When HR adds a new employee", subject "Activate your ACUBE account", "The link works once and expires in 72 hours.", CTA "Activate my account"); L2265 "Joiner welcome" ("One week before the joining date", subject "Welcome to ACube, {first_name}!", facts Manager, Buddy, "Reporting time" "9:30 AM, {joining_date}", CTA "Open my checklist"); L2266 "Checklist reminder" ("3 days before joining if items are pending", subject "3 onboarding items still pending", body "You still have {count} items on your onboarding checklist…", CTA "Finish checklist").
- Permissions (`docs/product/ROLE_PERMISSION_MATRIX.md` L77, "Onboarding pipeline"): employee "V o (own checklist)"; people_manager and project_manager "—"; hr "V C E b"; payroll "V b (payroll items)"; finance_viewer "—"; it_admin "V E b (IT items)"; org_admin "—". L76 "Employee IDs and invitations": hr "C b", org_admin "C a".

## Existing code (not onboarding)

- No onboarding module in `apps/api/internal` or `apps/web/features`. The employee status enum is `active`, `probation`, `on_notice`, `exited`; `api.gen.go` L3010 says "Status changes are not exposed yet; they arrive with the onboarding and exit slices."
- Invitations exist (HR-005): `apps/api/internal/employees/sensitive.go` `InviteEmployee` L142 (needs a work email, "Add a work email before inviting this person.") and `apps/api/internal/authn/invitation.go` (inspect, accept). `apps/web/features/auth/activate-help.tsx` L1-4 explains the invitation instead of the design's five-step activation wizard, which "needs onboarding self-service that is not built yet" (IMP-074, KL-100).
- Files and employee documents are in the contract (`createUpload`, `completeUpload`, `listEmployeeDocuments`, `attachEmployeeDocument`, `openapi.json` L5425-5796) but served only by the generated `Unserved` stub (`ErrNotImplemented`, `stub.gen.go` L191, L251); storage and scan providers exist. Notifications (`/me/notifications`) exist. Designations exist; no grade or CTC range field in the contract. Salary structures exist under `/payroll/salary-structures`.

## Responsive behaviour

- ≤1100px: `.ob-top` (calendar and attention) stacks to 1 column; board 2 columns (no further step, stays 2 on phones); joiner view `.np21` stacks to 1 column.
- ≤900px: app shell stacks (sidebar on top), sticky offsets change (L204, L364).
- ≤720px: kit toolbar and selection-bar rules (L162, L341) do not apply (no table on this page).
- The calendar row grid (`44px … minmax(120px,1fr) 104px`) has no breakpoint; behaviour on phones is not specified. KPI strip reflows (`auto-fit`, min 180px). Reduced motion turns animations off (L235).

## Illustrative constants (not approved; HR-006 proposed, HR-007 blocked)

- Today 1 Dec 2026; calendar window "Next 6 weeks"; readiness thresholds 7 days / 80% and 14 days / 50%; laptop task 5 days before joining; welcome email a week before; reminder 3 days before; invitation expiry 72 hours; reporting time 9:30 AM.
- KPIs "3", "Next: 7 Dec · 2 people", "7", "Across 3 joiners", "2", "Laptops for 7 Dec", "6 days"; nav badge 4; attention count 4.
- Checklist of 13 items and owners as tabled; "handbook 2.2"; laptop "ThinkPad T14 · ACU-LT-0188"; email domain `acubetechnologies.in`.
- Positions and grades G0-G5 with templates and ranges: Software Engineer G2 Standard · salaried ₹6L-₹10L; Senior Software Engineer G3 ₹10L-₹16L; Tech Lead G4 ₹16L-₹24L; QA Engineer G2 ₹5L-₹9L; Engineering Manager G5 "Leadership · with benefits" ₹28L-₹40L; Office Assistant G1 "Standard · ESI eligible" ₹2.2L-₹3L; Intern G0 "Interns · stipend" ₹1.8L-₹3L; out-of-range approver "CFO".
- Branches Chennai HQ, Coimbatore, Bengaluru, Hyderabad, Pune; day-one agenda times and items.
- People: joiners Rahul Menon, Sneha Pillai, Karan Shah, Ananya Rao, Mohit Verma, Deepa Nair; managers Karthik Raman, Anitha Joseph, Priya Venkatesh; buddy Arjun Mehta; HR partner Priya Venkatesh; IT Suresh Babu: fictional sample data. Codes ONB-3101 onwards.

## Inconsistencies and open questions

- Roles: the design shares the page with hr, admin (IT admin) and superadmin, all with the full HR view and the add form; the matrix gives it_admin IT items only, payroll payroll items only (no payroll view drawn), org_admin none, and platform admins no tenant data (X-14). The employee's own checklist (matrix "V o") has no employee route; the "New joiner's view" is an HR preview of one fixed joiner. Managers and buddies have no view, although the joiner view names them.
- Joiner identity: is a joiner an employee record (status before `active`/`probation`, which the enum lacks), a separate pre-hire record, or an invited user? The form uses a personal email and a "welcome email"; the existing invitation needs a work email and the template says it expires in 72 hours while `activate-help.tsx` cites a 7-day owner approval (A12).
- Checklist vs board: board progress groups (Docs 4, Payroll 6, IT 3) do not match the checklist groups (4, 7, 2); the sheet's "Checklist" tab shows four stage steps, not the items; stage moves ignore checklist completion; HR "checks each item" but no verify or reject state exists; the joiner can tick IT items.
- Buddy: base `hr.md` L31 lists "IT assets; buddy" as checklist items; the HTML has no buddy item or field, gives every joiner "Arjun Mehta" in the sheet, yet says "Karan Shah has no buddy".
- Counts: KPIs, attention list and nav badge are hard-coded and disagree with the data (tab count 5 vs nav 4; "Joining in December 3" while four sample dates fall in December).
- Add form: the raw `yyyy-mm-dd` date is stored, but the day maths expects "d Mon" and only knows Dec and Jan (L2110-2111), so a new joiner cannot be placed on the calendar as written. "Reporting manager" is free text. CTC outside the range only shows a hint; the CFO approval step, grades and salary templates have no source in the contract.
- Payroll and tax items (Form 11, nominations, tax regime "New regime is the default", previous employer salary, UAN) are HR-007, blocked; they must not be built as rules until decided.
- Documents need uploads (attested certificates, release letter, Form 16), which are contracted but unserved; e-signature for Form 11 ("signed online") is not designed.
- Not determinable from the file: who can edit the checklist template or per-joiner items; per-item due dates and escalation; what happens on a changed or missed joining date; whether "Joined this week" creates or activates the employee; audit events; IT task hand-off to the asset module (BR-AST-001 forbids handing a device "before joining"); department for the joiner (welcome template uses {department} and {designation}).
