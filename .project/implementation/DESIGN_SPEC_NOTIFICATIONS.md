# Notifications and email: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export, which stays the visual source of truth; re-read the anchors below before building each region. Main file `docs/reference/design-2026-12-12-project/Notifications.dc.html` (2,052 lines), plus the shell bell (every `*.dc.html`), the dashboard card (`Main.dc.html`), the company channel switches (`Settings.dc.html`) and the email template editor (`Integrations.dc.html`, tab "Email templates"). Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv`): row 01-05 "Notifications" (all roles, `/notifications`, notes `06-modules/employee-portal.md`, "revised: 01-05-c1"); row 01-05-c1 "Notifications (security)" (`08-prototype-source/security/01-05_notifications-c1.html`, "security types pending approval"); row 15-04 "Integrations & email templates" (`/admin/integrations`, system_admin, Super admin). Candidate notes: `06-modules/notifications.md` (L1-20), `06-modules/security-and-access.md` § 17 (L225-229) and rule 7 (L51), `06-modules/settings-and-admin.md` L39, L48, L50.

Goal: close KL-108 ("Announcements are not yet delivered as in-app notifications or by email … Also covers onboarding reminders and help desk notices") together with the email half of KL-90 and the notification half of KL-109. PRD rows: NOTIF-001 in-app (L357), NOTIF-002 email through a provider-neutral service with org-admin templates (L358), NOTIF-003 preferences per category and channel, some mandatory (L359), NOTIF-004 Teams/Slack deferred (L360), NOTIF-005 event list, proposed (L361); module acceptance L353: "every in-scope event creates one notification per recipient; deep links re-check authorization; email delivery is idempotent and retried, tested with a fake provider." Permission matrix (`docs/product/ROLE_PERMISSION_MATRIX.md`): "Notifications" V E o for every role (L106); "Integrations and email templates" org_admin only, V E a (L85); "Organization settings" org_admin V E a (L84).

Every event, recipient, timing (09:00 digest, Friday 4 PM, "3 days before"), lifetime (30 minutes, 72 hours, 5 minutes, 7 days), amount and name in the design is illustrative, not approved: NOTIF-005 is "Proposed", the candidate says "No security notification type is approved yet" (`notifications.md` L16) and adds no notification type or email kind of its own (`security-and-access.md` L59). See "Illustrative constants" at the end.

## Anchors

- Shell bell (identical in every file; here `Notifications.dc.html`): link L1002; label `tx.notifs` L1616; account-menu link "Notifications" L1639; icon path `P.bell` L1442. `DesignSystem.dc.html` L883 draws the bell as a button with aria-label "Notifications".
- Notifications page `.ac-page` L1068-1112: support-view banner L1069; header L1071-1082 (h1 L1073, subtitle L1074, actions L1076-1081); list card L1083-1111 (filter tablist L1084-1088, day groups L1089-1109, row L1094-1105, empty state L1110).
- Toast L1400-1415 (dismiss "Dismiss notification" L1411); `toastRun` L1722; `flash` L1735.
- Script: `BASE` items L2017-2027; manager extras `MGR` L2028; `class Component` L2029-2048 (role and list L2032-2034; tab filter L2035-2037; tones L2039; groups L2040-2042; empty L2043; actions L2044-2045).
- Dashboard card `Main.dc.html` L1204-1214 (header L1205, list L1206-1213); data `v.notes` L1680-1684; bell L972.
- Company switches `Settings.dc.html`: page L1068-1217 (side nav L1116, section rows from L1180, save bar L1213); data `SECS` L2122-2159 (Notifications L2153-2155, Integrations "Outgoing email" L2157), `NOTES` L2160; role superadmin only L2168.
- Email templates `Integrations.dc.html`: header L1163-1178 (subtitle L1167, tabs L1176-1177); integrations grid L1179-1184; template tab L1185-1337 (library `.slib` L1213-1264, editor card L1265-1336: head L1266-1272, view tabs L1273-1282, design styles L1285-1288, "turned off" bar L1289, preview L1290-1319, edit form L1322-1335). Script: `INTS` L2247-2254; `SAMPLE` L2256-2258; `T()` L2259; `TPL` L2260-2285; `GRPS` L2286; `fill`/`segs`/`varsOf` L2287-2289; `class Component` L2290-2331 (role L2293, tabs L2294, library L2304-2308, editor values L2309-2325, send test L2327, save L2328).
- Branding preview "Emails" figure (Companies kit panel; here `Notifications.dc.html` L1305-1311, used by `Companies.dc.html` "Use in emails" L2327-2331).
- CSS: shell stacking L204; selection/toolbar L162, L326, L341; reduced motion L235 (same kit lines in each file); `Settings.dc.html` L832 (≤900px), L886 (≤760px).

## Shared frame

- Breadcrumbs "Home › Notifications" (L2032). Visible to all six design roles (`shared:["employee","manager","hr","payroll","admin","superadmin"]`, L2032); the list differs only for manager (L2033).
- Header (no header card, no KPI strip, no header tabs): h1 "Notifications" (24/32, 600, letter-spacing −.01em); subtitle (13px muted) "Updates about your requests, approvals, payroll and the system." (L1074).
- Actions (L2045): "Preferences" (link, sliders icon) → `Profile.dc.html`, or `Settings.dc.html` for superadmin; "Mark all as read" (button, check icon), disabled when nothing is unread. Buttons 32px, 6px radius, 13px.
- Categories and tones (L2039): `appr` (Approvals) primary-soft / primary-soft-fg; `pay` (Payroll) success-soft / success; `sys` (System) surface-2 / fg-2. Icon per item from the data (book, rupee, approve, alert, laptop, cal, users).

## Bell (every page)

- 32px ghost icon link (4px radius, fg-2) to `Notifications.dc.html`; aria-label and tooltip "Notifications, 3 unread" (hard-coded through `tr`, L1616); a 7px primary dot, top 6px right 7px, with a 2px header-coloured ring, `aria-hidden`, always drawn (L1002). No popover, no count badge, no dropdown is designed. The account menu also links "Notifications" (L1639).

## Notifications page (L1068-1112)

### Filter tabs (L1084-1088)

- Card (10px radius, shadow); top bar 12px 16px with bottom border. `role="tablist"` aria-label "Filter"; buttons `role="tab"` 30px, 6px radius, 13px; selected: fg, 600, border-strong; others fg-2, 500, transparent border. Each tab shows a count (11px muted, `.num`), computed over all items (L2037).
- Tabs in order (L2036): "All", "Unread", "Approvals", "Payroll", "System". No Leave tab. Default "All". No loading state on switch.
- Sample counts, employee: All 9, Unread 4, Approvals 3, Payroll 2, System 4. Manager: All 11, Unread 6, Approvals 5, Payroll 2, System 4.

### Day groups and rows (L1089-1109)

- Groups in order "Today", "Yesterday", "Earlier" (L2040); label 11px/600, letter-spacing .06em, uppercase, muted, padding 10px 20px 6px. Empty groups are dropped. Items keep data order inside a group (not sorted by time: Today runs 09:00, 10:05, 09:30, 08:00).
- Row `<li>` (L1094): flex, gap 14px, padding 14px 20px, top border; background surface-2 when unread, else transparent. 34px icon tile (8px radius, category tone). Title 13px, 600 unread / 500 read; unread adds a 7px primary dot with visually hidden text "Unread" (L1097). Body 13px fg-2. Meta line (12px muted, gap 12px, margin-top 8px): time; the call-to-action link (600, no underline), which also marks the item read (L1101); "Mark as read" text button (24px, 12px, muted, transparent) only while unread (L1102).
- No row-level Approve or Open buttons, no dismiss or delete, no overflow menu, no selection, no pagination or "load more".
- Empty state (L1110), for every tab including filtered-empty: "You're all caught up" (600, fg) / "New notifications will appear here." (12px), padding 48px 16px, centred. No loading or error state is drawn.

### Actions

- "Mark as read" (row) and the call-to-action set that item read (state only, L2042).
- "Mark all as read" sets every item read and flashes "{n} notifications marked as read" (L2045; not pluralised, so "1 notifications").

### Sample items (L2018-2028; `[group, category, title, body, time, link, CTA, unread]`)

| Group | Cat | Title | Body | Time | CTA → page | Unread |
|---|---|---|---|---|---|---|
| Today | sys | Employee handbook 4.2 is published | 3 chapters changed: leave, timesheets and IT security. Please read them and acknowledge by 15 Dec. | 09:00 | Read and acknowledge → Handbook | yes |
| Today | pay | Payslip for November 2026 is ready | Net pay ₹1,22,280 was credited to HDFC Bank ••••4417. | 10:05 | View payslip → Payslips | yes |
| Today | appr | WFH request for Fri 4 Dec is pending | Karthik Raman hasn't decided yet. You'll be notified when he does. | 09:30 | View request → Leave | yes |
| Today | sys | Submit tax-saving proofs by 15 Jan | Old-regime proofs not verified by then are ignored for TDS. | 08:00 | Open declaration → Payslips | yes |
| Yesterday | appr | Timesheet for 16 – 22 Nov approved | Karthik Raman approved 40.0 h. Entries are now locked. | Yesterday, 17:42 | Open timesheet → Timesheet | no |
| Yesterday | sys | Asset acknowledgement recorded | You confirmed custody of ACU-LT-0142 and ACU-MS-0388. | Yesterday, 11:15 | View assets → Profile | no |
| Earlier | appr | Casual leave for Thu 24 Dec approved | 1 day · approved by Karthik Raman. | 27 Nov | View request → Leave | no |
| Earlier | sys | 2027 holiday calendar published | Chennai HQ has 12 holidays and 3 optional holidays next year. | 26 Nov | See holidays → Holidays | no |
| Earlier | pay | Deepavali bonus included in October pay | ₹25,000 festival bonus was added to your October payslip. | 30 Oct | View payslip → Payslips | no |
| Today (manager) | appr | 6 timesheets waiting for you | Week of 23 – 29 Nov. The oldest has waited 4 days. | 11:00 | Review → Approvals | yes |
| Today (manager) | appr | Vignesh logged 110% of available hours | Second week in a row on Kaveri Retail · POS Modernisation. | 10:40 | Open dashboard → PM dashboard | yes |

Time format: "HH:MM" today, "Yesterday, HH:MM", then "d Mon".

## Dashboard card "Recent notifications" (`Main.dc.html` L1204-1214)

- Section (flex 1.2 1 320px, 8px radius); h2 "Recent notifications" (15/22, 600), sub "Last 7 days" (12px muted), link "View all" with chevron → Notifications (L1205). Rows (L1208-1211): 6px dot (primary or faint), text 13px, time 12px muted; padding 12px 20px, top border. No actions, no icons, no empty state drawn.
- Data (L1681-1683): "Your payslip for November 2026 is ready to download." / "Today, 10:05" (primary dot); "Karthik Raman approved your timesheet for 16 – 22 Nov." / "Yesterday" (primary); "Submit tax-saving proofs for Tax Year 2026–27 by 15 Jan." / "27 Nov" (faint). The dot meaning (unread or recent) is not stated.

## Preferences

- **Per person: not drawn.** "Preferences" links to `Profile.dc.html` (L2045), which has no notification section (its only matches are the shell). The candidate places preferences in "My profile › Notifications": "per category, in-app, email and Teams" (`notifications.md` L10); "Security alerts are **mandatory**: they cannot be turned off" (L17).
- **Per company** (`Settings.dc.html` L2153-2155, superadmin only, "Apply to every branch"): section "Notifications" (bell icon, group "Access & alerts" L2161), description "What people are told, and how." Two groups of switches (`role="switch"`, L1195), all on by default:
  - "Channels": "Email for approval requests"; "In-app notifications".
  - "Scheduled": "Daily digest for managers at 09:00"; "Email when payslips are released"; "Timesheet reminders".
  - Saved through the page's sticky bar "Save changes" (L1213), toast "Saving settings…" (L2203). No per-event table, no mandatory marker, no audit text.
- Same page, "Integrations" (L2157): status row "Outgoing email" "Connected", hint "mail.acubetechnologies.in", button "Manage"; note (L2160) "Email templates, sign-in and device setup live in Integrations." with link "Open Integrations".
- **Per template** (Integrations, below): each email has an On/Off switch; "Turn all off" keeps "Security alerts and codes" (L2308).
- Mandatory events in the design: only "New sign-in alert" says "Security alerts can't be turned off." (L2263 `why`) and the "Turn all off" toast "The portal won't send any automatic email. Security alerts and codes still go out." (L2308).

## Email templates (`Integrations.dc.html`, tab "Email templates", L1185-1337)

- Page h1 "Integrations", subtitle "Connect sign-in, attendance devices, Jira, Teams and bank files. Edit the emails the portal sends." (L1167); header tabs "Integrations" (8, plug) and "Email templates" (25, mail) (L2294); action "API keys" (L2296). Superadmin only (L2293); the permission matrix gives the area to org_admin (L85).
- Integrations cards (L2250, L2253): "Microsoft Teams" · "Notifications" · Connected · "Approval requests and reminders arrive as Teams messages with Approve buttons." · "Last message 1h ago"; "Slack" · "Notifications" · Not connected · "Send notifications to Slack instead of, or as well as, Teams." Both deferred (NOTIF-004, PRD L91).
- Library (L1213-1264, L2306-2308): sticky card (flex 1 1 290px, max 330px, top 84px, max-height calc(100vh − 108px)); title "Email templates", sub "Sent by the portal", count 25; search placeholder "Search templates"; 7 collapsible groups (`GRPS` L2286) "Account & access", "Onboarding & exit", "Leave & attendance", "Timesheets", "Payroll", "Assets & help desk", "Company", with counts; item = name + trigger ("when"), or "Turned off · not sent" with an "Off" tag; current item primary-soft with a 2px primary bar. Footer "{n} of 25 emails on" + "Turn all off" / "Turn all on" (toasts "All emails turned off" / "All emails turned on" with the texts at L2308).
- Editor head (L1266-1272): 38px tone icon, template name (15/22, 600), trigger (12px muted); switch On/Off (toast "{name} turned off" / "The portal won't send this email until you turn it back on.", or "… turned on" / "It will be sent automatically again.", L2313); "Send test" (ghost, send icon; toast "Sending test email…" → "Test sent to your work email" / "“{subject}” with sample data.", L2327); "Save" (primary; toast "{name} saved" / "Used for every email from now on.", L2328).
- View tabs "Preview" (eye) / "Edit" (pen) (L2314); in Preview: checkbox "Highlight placeholders" (on) and segmented "Preview size" Desktop (720px) / Mobile (390px) (L2316-2317).
- "Design" radiogroup (aria-label "Email design", L1285-1288; L2318): "Classic" (Brand banner on top, default), "Minimal" (White header, thin accent line), "Bold" (Big colour header with the heading), "Centered" (Centered card, great on mobile), "Plain" (Looks like a personal email); toast "{label} design" / "Applies to all 25 emails once you save." The design is global, not per template.
- Off bar (L1289, `role="status"`): "**This email is turned off.** The portal won't send it until you turn it back on." with "Turn on".
- Preview (L1290-1319): envelope header "ACUBE People Team", "9:30 AM", "noreply@acubetechnologies.in · to {recipient}" (Karthik Raman for the leave request, else the sample employee, L2318); subject; brand band (logo, "ACUBE", "Employee Portal", icon, heading); hero icon; h1 heading; paragraphs (blank-line separated, placeholders highlighted); facts table (`role="table"`, key/value rows); CTA button and "Button not working? Paste this link into your browser:" + "https://portal.acubetechnologies.in/{path}"; sign-off "Stay safe," (Account & access) or "Thanks," with team "ACUBE Security", "Payroll team, ACube", "IT team, ACube" or "People team, ACube" (L2323); footer "You're getting this because you have an account on the ACUBE Employee Portal. {why}", links "Notification settings · Help desk · Privacy", address "ACubetech Solutions Pvt Ltd · Chennai, Tamil Nadu 600032".
- Edit (L1322-1335): "Subject" and "Heading" (2 columns); "Message" textarea (8 rows) with hint "Leave a blank line between paragraphs."; "Button label" (placeholder "No button") and "Sent from" (read-only "ACUBE People Team"); "Placeholders · click to add to the message" chips (`{key}`, tooltip "Sample: {value}") that append to the message (L2325). No validation, no unknown-placeholder check, no reset to default, no version history, no per-language copy, no recipient or trigger editing.

### The 25 templates (`TPL` L2261-2285; placeholders filled from `SAMPLE` L2256-2258)

| # | Id · group | Name · trigger | Subject | CTA (path) | Facts |
|---|---|---|---|---|---|
| 1 | invite · Account | Account invitation · When HR adds a new employee | Activate your ACUBE account | Activate my account (activate) | Employee ID, Joining date, Branch; body "The link works once and expires in 72 hours." |
| 2 | reset · Account | Password reset · When someone asks to reset their password | Reset your ACUBE password | Choose a new password (reset) | none; "The link expires in 30 minutes." |
| 3 | signin · Account | New sign-in alert · A sign-in from a new device | New sign-in to your ACUBE account | Secure my account (security) | Device, Location, Time; "Security alerts can't be turned off." |
| 4 | otp · Account | Two-step code · Each two-step verification sign-in | Your ACUBE sign-in code: {code} | none | Code; "It expires in 5 minutes." |
| 5 | prejoin · Onboarding | Joiner welcome · One week before the joining date | Welcome to ACube, {first_name}! | Open my checklist (onboarding) | Manager, Buddy, Reporting time |
| 6 | checklist · Onboarding | Checklist reminder · 3 days before joining if items are pending | 3 onboarding items still pending | Finish checklist (onboarding) | none |
| 7 | resign · Onboarding | Resignation acknowledged · When a resignation is accepted | We've received your resignation | View exit checklist (exit) | Last working day, Manager |
| 8 | relieve · Onboarding | Relieving letter · After full & final settlement is paid | Your relieving letter from ACube | Download letters (documents) | Last working day, Employee ID; "letters are attached" |
| 9 | leavereq · Leave | Leave request · To the manager when someone applies | {full_name} applied for {leave_type} | Review request (approvals) | Dates, Days, Balance after; body includes "Reason: {reason}." and "from Teams" |
| 10 | leaveok · Leave | Leave approved · When a manager approves leave | Your leave from {from_date} is approved | View my leave (leave) | Dates, Days, Remaining balance |
| 11 | leaveno · Leave | Leave rejected · When a manager rejects leave | Your leave request wasn't approved | Apply again (leave) | Dates, Days |
| 12 | missed · Leave | Missed check-in · Next morning after a day with no check-in | You missed a check-in on {missing_days} | Request correction (attendance) | none |
| 13 | tsdue · Timesheets | Timesheet reminder · Friday 4 PM if the week isn't submitted | Submit your timesheet for {week} | Open timesheet (timesheet) | Week, Logged; "{hours} of 40 hours … before 6 PM" |
| 14 | tsno · Timesheets | Timesheet sent back · When a manager rejects a timesheet | Your timesheet for {week} needs changes | Fix timesheet (timesheet) | Week, Project |
| 15 | payslip · Payroll | Payslip ready · After payroll is published | Your payslip for {month} is ready | View payslip (payslips) | Net pay, Pay date, Account "•••• {account_last4}"; "The PDF is protected with your PAN in capital letters." |
| 16 | revision · Payroll | Salary revision · When a new salary structure is released | Your revised salary from {effective} | View revision letter (salary) | Previous CTC, New CTC, Effective from |
| 17 | declare · Payroll | Declarations open · When the investment declaration window opens | Declare your investments for FY {fy} | Declare now (declarations) | Financial year, Closes on |
| 18 | claim · Payroll | Reimbursement approved · When a claim is approved for payout | {amount} reimbursement approved | View claim (claims) | Amount, Paid with |
| 19 | asset · Assets | Asset assigned · When IT assigns a device | {asset} assigned to you | Confirm receipt (assets) | Device, Asset tag |
| 20 | assetret · Assets | Asset return reminder · Before the last working day | Please return {asset} by {return_by} | See return steps (assets) | Device, Asset tag, Return by |
| 21 | ticket · Assets | Ticket resolved · When a help desk ticket is resolved | Resolved: {ticket_title} ({ticket_id}) | Rate the support (helpdesk) | Ticket, Subject; "reply to this email within 7 days to reopen it" |
| 22 | announce · Company | Announcement · When HR publishes an announcement | {title} | Read announcement (announcements) | none; body is the announcement text |
| 23 | holidays · Company | Holiday calendar published · When next year's holidays are published | The {year} holiday calendar is out | See the holidays (holidays) | Branch, Public holidays, Optional "2 of 3" |
| 24 | appraisal · Company | Appraisal reminder · 3 days before the self-review is due | Your self-assessment is due {due_date} | Start self-assessment (appraisals) | Due, Reviewer |
| 25 | anniv · Company | Work anniversary · On the work anniversary date | Happy {years}-year work anniversary, {first_name}! | none | none |

## Promises of notification or email elsewhere in the design

| File:line | Text (verbatim) |
|---|---|
| `Announcements.dc.html` L1031, L1973-1974 | "Notices for everyone or specific branches. They appear on the dashboard and in notifications."; drawer sub "Shows on the dashboard and as a notification"; toggle "Also send by email" |
| `Approvals.dc.html` L1156, L1639, L1671, L1690, L1708 | "Decide each request. The employee is notified straight away."; "{name} has been notified."; "Employees have been notified. Entries are locked for payroll."; "The employee has been notified with your reason." |
| `Leave.dc.html` L2297, L2311 | "Sent to Karthik Raman. You'll be notified when it's decided."; "Karthik Raman has been notified. You can cancel it until it's decided." |
| `Reimbursements.dc.html` L2365; `Payslips.dc.html` L2700 | "You'll be notified at each step." |
| `Payslips.dc.html` L1323, L2586, L1566, L2675 | "Email to me" → "Emailing payslip…" → "Sent to divya.natarajan@acubetechnologies.in"; "Notify me" / "We'll notify you" → "We'll email you when Form 130 for Tax Year … is ready" |
| `Onboarding.dc.html` L2132, L2136-2140 | "Reminder sent to {first}" / "Pending items listed in the email."; "They'll get a welcome email with their checklist", "Add and send welcome email", "Welcome email sent to {email}. IT gets a laptop task 5 days before joining." |
| `Activate.dc.html` L1268, L1917 | "We'll email you if anything needs a fix."; "Open the link in your welcome email to continue. It works until 28 Dec." (16-03 activation is replaced by candidate X-26) |
| `Handbook.dc.html` L2762-2787 | "Remind 60 pending" → "Sending reminders…" / "60 employees · email and in-app"; "They'll see a banner until they acknowledge."; publish toggle "Notify by email and in-app"; "Notifying 228 employees" / "Without notifications" |
| `Declarations.dc.html` L2227, L2244; `ProofVerification.dc.html` L2254 | "Reminders sent" / "Email and in-app · deadline 15 Jan 2027"; "They've been notified with your comment."; "Employee notified" |
| `Tickets.dc.html` L2326, L2337; `Organisation.dc.html` L1517, L2543 | "{by} has been notified and can reopen within 7 days."; "The assignee has been notified."; "New tickets are emailed to the team and assigned in turn." (field "Team email") |
| `Assets.dc.html` L1580, L1603, L1613; `MyAssets.dc.html` L2649, L2651 | "Employee notified. Due by last working day."; "Notifying {holder} and their manager"; "{emp} has been notified."; "{emp} will get an email." |
| `ITApprovals.dc.html` L2279, L2300, L2304 | "People are told by email."; "gets a sign-in email within 15 minutes"; "The reason is emailed to the person and their manager" |
| `Profile.dc.html` L2671-2696; `Salary.dc.html` L2524; `Appraisals.dc.html` L2736 | resignation "Karthik Raman and HR have been notified."; "You'll be notified when it's approved."; "Karthik Raman has been notified." |
| `Clients.dc.html` L2643, L2672, L2675 | toggles "Email the project manager", "Email them about this assignment"; "You'll be notified when it's done." |
| `Employees.dc.html` L2233, L2271; `Companies.dc.html` L2322, L2363 | "Delivered by email and in-app notification."; "onboarding invite sent to {email}"; "Reminder sent to {email}"; "An invite was sent to {email}." |
| `Reports.dc.html` L2248, L2271-2274; `PayrollReports.dc.html` L2348 | scheduled reports "Monthly · email", "Delivered by email to the people you choose", "Recipients" ("Emails, separated by commas"); "Schedule email" to finance@… (RPT-002, post-MVP) |
| `ResetPassword.dc.html` L1201, L1208, L1801, L1805, L1824, L1859 | "Enter your work email and we'll send you a reset link."; "Link sent to {email}. It expires in 30 minutes."; tips "One-time link", "No password sent by email", "Logged for security"; "Confirmation emailed"; "We've emailed you a confirmation." |
| `Audit.dc.html` L2261-2265, L2318; `SystemPages.dc.html` L2247; `SuperAdmin.dc.html` L2075 | payslip release diff "Emails" "212 sent · 0 bounced", related "Emails delivered"; "Priya Venkatesh has been emailed."; "The account owner has been emailed about this"; platform status "Email delivery" "Delayed · 12 min queue" |

## Responsive behaviour

- Notifications page: no page-specific breakpoint. Header wraps (title block flex 1 1 360px, actions wrap); tabs wrap; rows are flex with `min-width:0`, so long titles and bodies wrap. ≤900px the shell stacks and the sidebar goes on top (L204). Reduced motion turns animation off (L235).
- Dashboard card: flex 1.2 1 320px inside a wrapping row; stacks when the row is narrow.
- Settings: ≤900px the side nav and section stack (`Settings.dc.html` L832); ≤760px each setting row is one column (L886).
- Integrations templates: library (290-330px) and editor (flex 999 1 640px) wrap, so below roughly 950px the editor drops under the sticky library. Preview width is chosen by the Desktop/Mobile toggle (720px / 390px, max-width 100%); the edit form keeps 2 columns (no breakpoint).
- Candidate states (`notifications.md` L20): "unread (highlighted, with a screen-reader "Unread" label), read, empty, loading (skeleton), error with retry, and filtered-empty"; below 640px drawers are full screen (`accessibility.md` L103).

## Illustrative constants (not approved; NOTIF-005 and the security types open)

- Bell label "Notifications, 3 unread"; dashboard "Last 7 days"; groups Today / Yesterday / Earlier.
- Company switches: "Daily digest for managers at 09:00"; payslip email; timesheet reminders; "Outgoing email" host "mail.acubetechnologies.in".
- Timings: invitation 72 hours; reset link 30 minutes; sign-in code 5 minutes; joiner welcome one week before joining; checklist reminder 3 days before; missed check-in next morning; timesheet reminder Friday 4 PM, submit before 6 PM, 40 hours; appraisal 3 days before; ticket reopen 7 days; Form 130 email.
- Sender "ACUBE People Team" <noreply@acubetechnologies.in>; portal "https://portal.acubetechnologies.in/"; footer company "ACubetech Solutions Pvt Ltd · Chennai, Tamil Nadu 600032".
- `SAMPLE` values (L2256-2258): Divya Natarajan ACU-0418, net pay ₹1,24,560, account 4417, CTC ₹16.2 L → ₹18.4 L, claim ₹3,450, ticket HD-2381, asset ACU-LT-0217, code "482 913", device "Chrome on Windows", location "Chennai, India". Page items: net pay ₹1,22,280, HDFC ••••4417, ₹25,000 Deepavali bonus, handbook 4.2, ACU-LT-0142, ACU-MS-0388. People are fictional sample data (X-32: label sample data).

## Inconsistencies and open questions

- **Event catalogue.** NOTIF-005 is proposed; the design shows about 40 events across files (table above) and 25 email templates, the candidate list is shorter (`notifications.md` L11: "payslip ready, approvals assigned, request decisions, declaration and proof deadlines, holiday calendar published, asset assignment, ticket replies, announcements"). Which events, recipients, categories and channels, and which are mandatory, is a business rule ("not invented here", `docs/architecture/NOTIFICATIONS.md` L23). Owner decision needed.
- **Sensitive content (security wins).** `notifications` forbids "salary, bank or identity numbers" (00007 L19) and the security types carry a fixed title and empty body (proposal E.1, `.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL.md` L574). The design puts net pay and bank digits in a notification body (L2019), a bonus amount (L2026), and in emails net pay, account digits and a PAN hint (#15), old and new CTC (#16), claim amount (#18) and a free-text leave reason (#9). Recommend: no amounts, CTC, bank or PAN digits, reasons or other HR content in in-app bodies or email; the email says what happened and links to the screen, where the server checks again. Candidate rule: "Notifications never contain tokens, codes or links that act on their own" (`notifications.md` L19); "Tokens, codes, hashes, invitation links … never appear in the UI, audit details or notifications" (`security-and-access.md` L51). Logs never contain email bodies (`docs/security/SECURITY_CONTROLS.md` L227).
- **Templates that conflict with approved decisions.** #4 "Two-step code" emails a code (in the subject): privileged roles use TOTP enrolment, "not an emailed code" (`security-and-access.md` L145; X-26). #3 "New sign-in alert" is not an approved type. #1 asks the invitee to "complete your joining details" before activation, while X-26 says "no Aadhaar, bank or document collection before activation" (`settings-and-admin.md` L50); its "72 hours" and #2's "30 minutes" are undecided lifetimes (`invitation_max_seconds`, `password_reset_seconds`, P2); the current reset screen says "expires after an hour" (`apps/web/features/auth/signed-out-frame.tsx` L80). #8 attaches letters and `Payslips.dc.html` "Email to me" sends a payslip: no attachment rule exists. #21 relies on inbound email replies (KL-109).
- **Bell.** Candidate: "Bell popover (latest 8)" and "inline Approve/Open buttons" (`notifications.md` L6, L9; NOTIF-001 says "inline actions where safe"); the 2026-12-12 design draws a plain link with an always-on dot and no row actions. The bell label hard-codes "3 unread" while the data has 4 (employee) or 6 (manager) unread.
- **Filters.** Design: All, Unread, Approvals, Payroll, System. Candidate: "All, Approvals, Payroll, Leave, System, plus Unread". The mapping of real types to categories is not specified (security types fall under System?).
- **Mark all read.** Drawn, but the contract has no such operation (KL-90). Toast not pluralised.
- **Preferences location.** Design links to Profile (no section exists), superadmin to Settings; candidate "My profile › Notifications"; code shows them beside the inbox on `/notifications`. Per-person preferences (NOTIF-003: per category, in-app, email, Teams) versus company switches (Settings: approval email, in-app on/off, digest, payslip email, timesheet reminders) versus per-template On/Off (Integrations): precedence is not specified. "In-app notifications" off company-wide would also silence mandatory security alerts.
- **Who edits templates.** Design: superadmin on the Integrations page; matrix: org_admin (L85); PRD ADM-001 "Org admins … manage email templates". Whether templates and the "Design" style are per company or platform-wide, versioned, localised (`NOTIFICATIONS.md` L23 "English and Tamil first"; the mailer has only `en`) and audited is open. The footer names one company ("ACubetech Solutions Pvt Ltd") and "ACUBE Technologies Pvt Ltd" elsewhere (`Companies.dc.html` L2302); per-company email branding ("Use in emails", `Companies.dc.html` L2331) is deferred with tenant branding (X-25, `organization.md` L34).
- **Provider.** Settings shows "Outgoing email · Connected · mail.acubetechnologies.in" (SMTP-like); the contract allows providers `ses`, `resend`, `fake` (00007 L31) and neither adapter is built (KL-28; hosting decision BR-INFRA-001).
- **Scheduled sends.** Digest, reminders (timesheet, checklist, missed check-in, appraisal, asset return, declarations) need scheduled jobs and attendance, timesheet and appraisal rules that are not approved; Teams/Slack are deferred.
- **Not determinable from the files:** retention and pagination of the inbox; how "Today/Yesterday" uses the company time zone; deduplication of repeated reminders; quiet hours (not required); what "Delivered" shows to the person (code returns deliveries per notification); bounce handling in the UI (Audit shows "212 sent · 0 bounced"); email to the personal address for joiners versus work address for employees.

## Existing code (2026-12-15)

### Event inventory (23 rows)

Grep basis: `notif|remind|not sent|KL-108|welcome` over `apps/api/internal` and `apps/web/features`, and `INSERT INTO notifications|notify_users(|notify_admins(` over the API and migrations: only the 00009 security functions (and seeds/tests) write notification rows.

| # | Event | Module | File:line | Recipient | Current behaviour |
|---|---|---|---|---|---|
| 1 | 11 security notification types (approval requested/decided, access removed, grant removed, action refused, second-admin update, clearance ×4, suspension requested) | security (database) | `db/migrations/00009_delegation_approval.sql` L303-318 (catalogue), L402 `app.notify_admins`, L854 `app.notify_users` | Admin-equivalent users, requester, target (never the suspension target) | **In-app, built.** Fixed title, empty body, empty link; no email |
| 2 | Password reset requested | authn | `apps/api/internal/authn/password.go` L47-67 → `auth_request_password_reset` (`db/migrations/00012_background_jobs.sql` L448-507) | The account's email | **Email via outbox** kind `password_reset` (token encrypted); delivered only where a mailer runs (demo console) |
| 3 | Employee sign-in invitation | employees | `apps/api/internal/employees/sensitive.go` L138-142 → `admin_issue_invitation` | The work email | **Email via outbox** kind `invitation` |
| 4 | First/second admin invitation, first-admin notice, email confirmation, email-change confirmation | platform, recovery (database) | 00009 writers; kinds in 00012 L335-336 | First admin, named recipient, target | **Email via outbox** (5 kinds) |
| 5 | Announcement published | announcements | `apps/api/internal/announcements/announcements.go` L5-6, L438 | Audience | **Silent**: shown on the dashboard and reader only; UI still says "Shows on the dashboard and as a notification" (`apps/web/features/announcements/hr-announcements.tsx` L356) and "… and in notifications." (L55) |
| 6 | Announcement "Also send by email" | announcements | `announcements.go` L327-329, L383-384 (`email_requested`); `hr-announcements.tsx` L224, L478 | Audience | **Recorded only**: badge "Email requested" (KL-108) |
| 7 | Joiner welcome email | onboarding | `apps/api/internal/onboarding/writes.go` L114-120 (`welcome_requested_at`); `apps/web/features/onboarding/joiner-form.tsx` L215-229; `hr-onboarding.tsx` L159 | Joiner's personal email | **Recorded only**; toast "Welcome email requested for {email}; it goes out once email delivery is set up." Sheet "Welcome email: Requested" (`onboarding-sheet.tsx` L318) |
| 8 | Onboarding reminder | onboarding | `writes.go` L329-353 (`reminder_count + 1`, audit `onboarding.reminded`); `hr-onboarding.tsx` L54-62; `onboarding-sheet.tsx` L381 | Joiner | **Recorded only**; toast "Reminder recorded for {first}" / "The email with their pending items goes out once email delivery is set up." |
| 9 | Help desk reply | helpdesk | `apps/api/internal/helpdesk/helpdesk.go` L592 `AddTicketMessage`; `apps/web/features/helpdesk/ticket-sheet.tsx` L42, L406 | Requester or assignee | **Recorded on the ticket**; toast "Reply sent" / "It is recorded on the ticket; notifications are not sent yet." |
| 10 | Help desk asks the requester | helpdesk | `helpdesk.go` L656; `ticket-sheet.tsx` L408 | Requester | **Recorded**; toast "Asked {first} for details" / same text |
| 11 | Ticket raised, assigned, resolved, closed, reopened | helpdesk | `helpdesk.go` L481, L625, L685, L716, L735; package note L8-9 (KL-109) | Queue team, assignee, requester | **Silent** |
| 12 | Approval step decided (leave, WFH, timesheet and other chains) | approvals | `apps/api/internal/approvals/approvals.go` L228 | Requester | **Silent** |
| 13 | Leave or WFH applied | leave | `apps/api/internal/leave/requests.go` L419 | Approver | **Silent** (pending item appears in Approvals) |
| 14 | Timesheet week submitted | timesheets | `apps/api/internal/timesheets/timesheets.go` L685 | Approver | **Silent** |
| 15 | Claim submitted, verified, rejected | reimbursements | `apps/api/internal/reimbursements/reimbursements.go` L516, L790, L828, L836 | Approver, claimant | **Silent** |
| 16 | Payroll disbursed (payslips available) | payroll | `apps/api/internal/payroll/runs.go` L969 | Each paid employee | **Silent** |
| 17 | Loan approved or rejected | payroll | `apps/api/internal/payroll/loans.go` L535, L549 | Borrower | **Silent** |
| 18 | Payroll run unlock requested or approved | payroll | `apps/api/internal/payroll/unlock.go` L101, L142, L178 | Approver, requester | **Silent** |
| 19 | Tax declaration window set | payroll | `apps/api/internal/payroll/declarations.go` L450; "Remind pending" not drawn (`apps/web/features/payroll/declarations.tsx` L6-7) | Employees | **Silent** |
| 20 | Asset assigned, returned, request advanced | assets | `apps/api/internal/assets/assets.go` L396, L454, L806 | Holder, requester | **Silent** |
| 21 | Resignation, exit started, exit confirmed | exits | `apps/api/internal/exits/writes.go` L84, L211, L288 | Manager, HR, leaver | **Silent** |
| 22 | Holiday calendar published | org | `apps/api/internal/org/holidays.go` L190 | Branch employees | **Silent** |
| 23 | Attendance correction requested | attendance | `apps/api/internal/attendance/attendance.go` L528 | Approver | **Silent** |

### In-app inbox (built, S4, IMP-065)

- Tables: `notifications` (`db/migrations/00007_notifications_audit.sql` L5-19: type `^[a-z][a-z_]*(\.[a-z][a-z_]*)+$`, title 1-200, body ≤ 2000, `link_path` starting "/", ≤ 500, `dedupe_key` with a unique index per recipient; comment "Content must not include salary, bank or identity numbers.") and `notification_deliveries` (L25-34: channel `email` only; status queued, accepted, delivered, bounced, failed, suppressed; provider ses, resend, fake; attempts; last error). Recipient-only row security and read-only-except-`read_at` grants: `00023_audit_and_inbox_reads.sql` L5-25; the app role cannot insert, so writers are definer functions.
- Queries `db/queries/notifications.sql` L3-35 (create with dedupe, list, count unread, mark read, create/update delivery).
- API `apps/api/internal/activity/activity.go`: `GET /me/notifications` (L154-202, cursor pages, `unreadOnly`, deliveries included), `GET /me/notifications/unread-count` (L205-213), `POST /me/notifications/{id}/read` (L216-235, idempotent, 404 for others), `GET /me/notification-preferences` (L240-270: every security type, `in_app`, enabled, mandatory), `PUT` (L273-306: only no-op changes; off → 422 `mandatory_notification`; nothing stored, KL-90). No mark-all, no delete, no email preference.
- Web `apps/web/features/activity/notifications.tsx`: bell link with unread dot and "Notifications, {n} unread" (L48-77); inbox "All"/"Unread", "Mark read", "Open" (safe internal path only), "Show more" (L79-199), empty "No notifications yet" / "Approvals, decisions and security alerts appear here." and "You're all caught up" / "Nothing unread."; preferences table "Type" / "In app" with "Required" and the note "Security alerts are required and can't be turned off. Email delivery arrives later." (L201-250). `screens.tsx` L17-25 puts inbox and preferences side by side on `/notifications`. Dashboard card "Recent notifications" with "View all" (`apps/web/features/dashboard/dashboard.tsx` L975-990).

### Mail infrastructure

- **Outbox:** `app.auth_email_outbox` (`00008_tenant_binding_credentials.sql` L146-159; payload encrypted to the mailer's public key, 1-8192 bytes, no runtime privilege), extended in `00012_background_jobs.sql` L326-384: attempts ≤ 5, 300-second lease, `failed_at`, required source (`app.outbox_source` trigger), kinds limited to `invitation`, `first_admin_invitation`, `first_admin_notice`, `second_admin_invitation`, `email_confirmation`, `email_change_confirmation`, `password_reset` (L335-336). `app.mailer_claim_next()` and `app.mailer_mark_sent(id, lease)` for `acube_mailer` only (L391-437); `app.mailer_keys` and `app.mailer_encrypt` (00009 L1748, L1794); writers fail closed with ACB02 without an active key (00012 L456-457). No notification email kind exists, and nothing writes `notification_deliveries`.
- **Mailer:** `apps/api/internal/mailer/mailer.go` (claim → decrypt → `Sender.Send` → mark sent under the lease; idempotency key `outbox:{id}`; logs carry ID, kind and attempt only; template ID = kind; locale `en` only, L43; a JSON payload's string fields become template data) and `store.go`. Tests `mailer_test.go`, `mailer_integration_test.go`.
- **Provider contract:** `apps/api/internal/providers/email/email.go` (`Sender`, one recipient per message, header-injection and address checks, correlation must hold identifiers, never personal data), `state.go` (delivery state machine; delivered and bounced only from verified provider events), `emailfake` (in-memory, dedupe, suppression, failure on demand), `emailtest` contract suite. Docs `docs/architecture/EMAIL_PROVIDERS.md` (SES and Resend adapters not built, KL-28; webhooks and suppression designed, not built).
- **Channel contract:** `apps/api/internal/providers/notify/notify.go` (`Channel.Deliver`, idempotent per notification ID; data keys are identifiers) and `notify/inapp/inapp.go` (in-memory test double only). Design `docs/architecture/NOTIFICATIONS.md`: store the notification in the business transaction, enqueue one delivery job per enabled channel (`EnqueueTx`), retry or dead-letter; preferences and mandatory rules undecided. P09 D-7: "Email is an outbox channel. 'Delivered' is recorded only when the provider confirms."
- **Dev mail sink:** `apitest.ConsoleSender` (`apps/api/internal/apitest/serve.go` L133-161) prints reset and invitation links, other kinds as kind and recipient only; used by the demo and its tests (`apps/api/internal/serve/demo_integration_test.go` L44-47, L560-566). No SMTP adapter, no HTML/text template renderer (no `html/template` or `text/template` in `apps/api`), and the `worker` command (`apps/api/cmd/api/main.go` L50-121) runs River but not the mailer: no deployed process sends email today.
- **Jobs:** River in schema `river` with `acube_worker` (00012; P09 D-1 to D-6); job tokens for tenant jobs (P09 D-4) would be needed for scheduled reminders and digests.
- **Related limitations:** KL-28 (providers), KL-90 (email delivery of notifications, mark-all), KL-108 (announcements, onboarding, help desk delivery), KL-109 (help desk notifications, inbound email).
