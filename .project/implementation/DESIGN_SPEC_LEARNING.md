# Learning platforms: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/Learning.dc.html`, 2,384 lines), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv` L9): row 01-08 "Learning platforms", route `/learning`, primary role employee, roles "All roles", notes `06-modules/employee-portal.md`. Candidate notes: `employee-portal.md` § "Learning" L67-78 (tabs, cards, access log, and the **security requirement** at L76); `SCREENS.md` L18 ("Shared logins masked with logged reveal."); `KNOWN-GAPS.md` L39 (C5, vendor terms for shared accounts); `navigation-flows.md` L22 and L62 (it_admin "Masters › Learning platforms"); `component-specifications.md` L169 (the shared-login notice). One file, three tabs: `shared:["employee","manager","hr","payroll","admin","superadmin"]`, default role employee (L2337). admin and superadmin get the admin variant (L2338); the four others share the employee variant.

PRD: LRN-001 "Learning platforms. Employees see learning platforms and log learning time. Shared logins are revealed only on request, fetched one time and audited." (Could, Post-MVP, Proposed, L407), in § 6.21 "In the design but not in Prompt 02's domain list. Kept, not discarded, and proposed for post-MVP pending `BR-SCOPE-001`." (L395). BR-SCOPE-001 is now Approved with learning post-MVP (`BUSINESS_RULE_DECISIONS.md` L46, L104). BR-LRN-001 "Whether learning platform vendor terms allow shared logins" is **Open** (L69; options "A: shared logins allowed. B: personal seats only."). `IMPLEMENTATION_ROADMAP.md` L30: "S22 learning part blocked by BR-LRN-001". `DESIGN_2026-12-12_INVENTORY.md` L71: Learning "Not built", outside the 2026-12-12 directive's module list.

Every platform, plan, seat count, credential, goal, hour figure, course, date and name in the design is illustrative, not approved. The sample includes literal shared passwords in the page script (L2328-2329); they are sample data and must never be copied into code, fixtures or seeds. See "Illustrative constants" at the end.

## Anchors

- Page `.ac-page` L1062; support-view banner L1063; header card `.ig-hcard.hk-head` L1064-1079 (title L1067, subtitle L1068, actions L1070-1075, KPI strip `.hk-stats` L1076, tabs `.ac-tabs` L1077-1078).
- Platforms pane L1080-1104: notice `.ln-note` L1081; grid `.ln-grid` L1082; card `.ln-card` L1084-1101 (top L1085, description L1086, sign-in details L1087-1094: shared-login block L1088-1092, SSO block L1093; seats L1095; footer L1096-1100).
- My learning pane L1105-1124: "This year" panel L1107-1114 (ring L1110, months L1111, caption L1113); "Suggested for you" L1115-1118; "Learning log" L1120-1123.
- Access log pane L1125 onwards: kit table box (toolbar L1131-1150, filter chips L1158-1162, popovers L1181-1205, selection bar L1211-1229 (unused), card views L1239-1327 (unused: `noCards`), rows L1389-1406, empty state L1411, footer L1418-1419).
- Form drawer/modal L1432-1439 onwards (title L1432, close L1435). Record sheet L1500-1642: in the kit, not used (no `sheetVals` call in the component).
- CSS: `.lncred`/`.lnrow`/`.lnib` L847-852; `.ln-note` L853; `.ln-grid` L854-855; card L856-868 (`.ln-open` L868); `.ln-two` L869-870; year/months L871-877; `.ln-date` L878-880; reduced motion L235; `[data-pgrid]` ≤980px L388.
- Script: `NAVSETS` employee L1805 ("Support & growth": Help desk, Appraisal, Learning), manager L1810 (Help desk, Learning), hr L1812-1816 (no Learning), payroll L1818-1821 (no Learning), admin L1825 ("Masters": "Learning platforms"), superadmin L1828-1830 (no Learning); `crumbsOf` L1879; `toastRun` L2033; `flash` L2046; `hk` L2081-2082; `acts` L2087; `tableVals` L2094 (footer L2207); `drawerVals` L2221-2256 (required message L2227, modal/drawer rule L2242, widths L2247); `openDrawer` L2320; `tabsOf` L2322-2325 (360 ms tab loading); data `PL` L2327-2332, `LOG` L2333.
- `class Component` L2334-2380: role, admin flag and crumbs L2337-2339; tabs L2342; KPIs L2344; ring and months L2345-2346; `logIt` L2347; header actions L2349-2350; platform cards L2351-2362 (reveal L2358, copy username L2359, copy password L2360, request L2361-2362); learning log L2363-2367; suggestions L2368; access-log table L2369-2371; drawers L2372-2377 ("log" L2372-2374, "add" L2375-2377).

## Shared frame

- Header card as in the kit: h1 "Learning" (24/32, 600, L1067); subtitle "Courses and tools ACube pays for. Learn on company time and log it against Training & L&D." (L1068).
- Breadcrumbs: every role "Support & growth › Learning" (L2337); admin "Masters › Learning platforms" (L2339). superadmin keeps "Support & growth › Learning" though it has no nav entry.
- Header actions (L2349-2350):
  - admin, superadmin: "Rotate passwords" (refresh icon) → toast loading "Rotating shared passwords…", success "Passwords changed for Udemy and Pluralsight" / "Employees see the new ones here right away."; "Add platform" (plus, primary) → opens the "add" drawer with "How people sign in" preset "Team login".
  - all other roles: "Suggest a course" (mail icon) → flash "Suggestion sent to L&D" / "We review requests every Friday." No form.
- KPI strip (L2344), same for every role, all fixed values:

| Label | Value | Sub-text | Tone |
|---|---|---|---|
| This year | "59h" | "Goal 60h · 1h to go" (success colour) | ok |
| Last 30 days | "6h 15m" | "4 sessions" | info |
| Platforms | count of platforms = "5" | "3 paid · 2 free" | pri |
| Free seats | "15" | "Across Udemy and Pluralsight" | neu |

- Tabs (L2342), with the 360 ms loading state on switch: "Platforms" (cap icon, count = number of platforms, "5"), "My learning" (chart icon, no count), and for admin/superadmin only "Access log" (lock icon, count = log rows, "5"). Default "Platforms".
- Support view (superadmin, other tenant): kit banner (L1063), as in other pages.

## Platforms tab (all roles; L1080-1104, L2351-2362)

- Notice above the grid (lock icon, 12.5px muted): "Team logins are for ACube employees only. Every reveal is logged and IT changes passwords monthly." (L1081).
- Grid: 3 columns, 16px gap, 2 columns at ≤1100px (L854-855). Card: 16px padding, 14px radius, border, shadow (L856).
- Card top (L1085): 40px logo tile (initials on brand colour, 11px radius); name (14.5px/650); plan line (12px muted); pill with the sign-in method: "Team login" in warning-soft/warning, every other method in success-soft/success (L2355).
- Description, clamped to 2 lines (L862).
- Sign-in details (collapsed by default; L1087-1094):
  - Toggle button in the footer: "Sign-in details" (shared login) or "How to sign in" (SSO or personal account); "Hide" when open; `aria-expanded` (L2353, L1097).
  - Shared login (method "Team login"): grey box (`.lncred`) with rows "Username" (monospace value, 28px icon button "Copy username") and "Password" (monospace, masked "••••••••••••" with 0.12em letter-spacing, or the clear value when shown; icon button with `aria-pressed`, label "Reveal password"/"Hide password", eye/eye-off icon; icon button "Copy password"); then 11px muted line with the rotation note, e.g. "Password changed 1 Dec 2026 by Suresh Babu" (L1089-1091).
  - SSO or personal account: one row with a success tick and the platform's text, e.g. "Sign in with your @acubetechnologies.in email. No shared password." (L1093, L2330-2332).
- Seats row (L1095, L2352-2354): label "Seats" with "{used} of {total}" (plus " · full" when used ≥ total) and a bar at used ÷ total, or label "Access" with "Free · unlimited" and no bar when the seats text has no "n of m". Bar/text colour: error when full, warning at ≥ 85%, otherwise `--c2`; success for unlimited.
- Footer (L1096-1100): the toggle; for seat-limited platforms only a link button "Join waitlist" (Claude) or "Request a seat" (others); "Open" (primary, external-link icon) to the vendor URL in a new tab (`rel="noopener noreferrer"`).
- Request actions (L2362), flash only:
  - Claude: "Added to the Claude waitlist" / "You're number 4. We'll email you when a seat frees up."
  - SSO platform with seats (none in the sample other than Claude): "Opening the L&D reimbursement form".
  - Shared-login platform: "Seat request sent to IT".

### Shared-login reveal and copy flow (L2347, L2358-2360)

As drawn:

1. The card is collapsed; nothing about the credential shows.
2. "Sign-in details" opens the box: the username is shown in clear at once, the password masked. Opening logs nothing.
3. "Reveal password" shows the password and, only on the reveal (not on hide), appends an access-log entry "{me} · {platform} · Revealed password · Just now · Chennai HQ" and flashes "Password shown" / "This view is logged. It hides again when you leave the page." "Hide password" re-masks without logging.
4. "Copy username" copies and logs "Copied username"; flash "Username copied".
5. "Copy password" copies (whether or not revealed) and logs "Copied password"; flash "Password copied" / "Paste it on the {platform} sign-in page. Access logged."
6. Re-masking: state is per page view (`shown` in component state), so the password hides again on leaving the page; there is no timer, and nothing clears the clipboard.

In the prototype the clear passwords sit in the page data from the start (L2328-2329); the masking is visual only. The candidate overlay overrides this (security wins): "shared passwords are never sent to the browser until Reveal or Copy is pressed. They are fetched one-time with an audit entry." (`employee-portal.md` L76), matching PRD LRN-001. The permission matrix models it as "R" (reveal a masked value, audited; `ROLE_PERMISSION_MATRIX.md` L63, L111). No other security document (`docs/security/`) has a rule for shared credentials: no storage, encryption, rotation, re-mask timeout, clipboard or rate-limit decision exists. The design also implies that the employee variant shows the username without a reveal.

## My learning tab (all roles; L1105-1124, L2344-2368)

- Two panels side by side (`.ln-two`, 1.2fr / 1fr; one column at ≤1000px, L869-870), then the log panel full width.
- "This year" / "Hours logged against Training & L&D" (L1108): 112px ring, success stroke at 59 ÷ 60 (L2345), centre "59h" and "of 60h goal" (aria "59 of 60 hours", L1110); 11 monthly bars J-N (heights from fixed values 3,5,2,6,8,4,7,9,5,6,4 over 9; the current month, N, in primary, others `--c2` at 55%; L2346); caption "One more hour to reach your goal. Best month was August with 9 hours." (L1113). All fixed; logging time changes none of them.
- "Suggested for you" / "Based on your skills and projects" (L1116): three rows (32px logo tile, title, sub-line, "Start" link to the vendor in a new tab, L2368):

| Title | Sub-line |
|---|---|
| Kubernetes for developers | "Udemy · 12h · fits your 'Intermediate' skill" |
| AWS Solutions Architect – Professional | "AWS Skill Builder · renews your Associate cert" |
| Prompting and code review with Claude | "Claude · try it on your next PR" |

- "Learning log" (L1121-1122): sub-line "{h}h {m}m in the last 30 days · {n} sessions" computed from the log (sample "6h 15m in the last 30 days · 4 sessions", L2366, although it sums every row, not the last 30 days); button "Log time" → "log" drawer. Rows: 40px date tile (day bold, month small uppercase), title (course or topic), sub-line platform, duration right-aligned bold ("1h 35m", "40m", "2h 10m", "1h 50m"; L2365). No edit, delete, filter or empty state.

### Form "Log learning time" (L2372-2374)

- Kit form, 4 fields → centred 480px modal (L2242, L2247). Title "Log learning time"; sub "Counts towards your 60-hour yearly goal"; save "Save".
- Fields:
  1. "Platform" * choice (segmented), options = platform names (5); preset "Udemy Business" (L2367).
  2. "Course or topic" * text.
  3. "Minutes" * number, half width.
  4. "Date" * date, half width.
- Validation after a submit attempt only: "{Label} is required." ("Platform is required.", "Course or topic is required.", "Minutes is required.", "Date is required."). Nothing else is checked: zero or negative minutes, a maximum, a future date, a date before joining, duplicates.
- Toast: loading "Saving…" (1100 ms), success "Learning time logged" / "{minutes} minutes added."; the row is added to the top of the log (date shown as the raw input value). No link to a timesheet entry is made, although the subtitle says time is logged "against Training & L&D".

## Access log tab (admin, superadmin; L1125, L2369-2371)

- Kit table, label "Access log", min width 760px, no card view (`noCards`), not selectable, no status segment.
- Toolbar: search (placeholder "Search people or platforms"; matches the whole row text); "Filter" with "Platform" (Udemy Business, Pluralsight) and "Action" (Revealed password, Copied password, Copied username), values with counts, chips with is/is not and "Clear all"; "Sort"; "Group".
- Columns:

| Column | Width | Cell |
|---|---|---|
| Employee | `minmax(190px,1.3fr)` | person (avatar, name, sub-line branch) |
| Platform | `minmax(150px,1fr)` | text |
| Action | 160px | badge: "Revealed password" warn, others neutral |
| When | 140px | text ("Today 10:14", "Yesterday 16:40", "30 Nov 2026") |

- Footer "Showing {n} of {N}" with previous/next page buttons; empty state "Nothing matches" / "Try a different filter or search." No export, no date-range filter, no row detail.
- Rows (L2333): Divya Natarajan · Udemy Business · Revealed password · Today 10:14 · Chennai HQ; Arjun Mehta · Pluralsight · Copied password · Today 09:02 · Bengaluru; Meena Krishnan · Udemy Business · Copied username · Yesterday 16:40 · Chennai HQ; Farhan Ahmed · Udemy Business · Revealed password · Yesterday 11:21 · Coimbatore; Kavya Iyer · Pluralsight · Revealed password · 30 Nov 2026 · Coimbatore. New entries are added by the reveal/copy actions with branch fixed to "Chennai HQ" (L2347).

### Form "Add a learning platform" (L2375-2377)

- 6 fields → right-hand 520px drawer. Title "Add a learning platform"; sub "Visible to every employee"; save "Add platform"; footer text "Prefer SSO or individual seats. Use a shared login only when the vendor doesn't support either."
- Fields:
  1. "Platform name" * text.
  2. "Website" * text, placeholder "https://".
  3. "How people sign in" * choice: "Team login", "Work email (SSO)", "Personal account"; preset "Team login".
  4. "Shared username" text, half width, optional.
  5. "Shared password" text (not a password input), half width, monospace, optional.
  6. "What it's good for" multi-line, optional.
- Validation: required only ("Platform name is required.", "Website is required.", "How people sign in is required."). Username/password are not required for "Team login" nor hidden for the other methods; no URL check, no logo, plan, seat total, SSO text or visibility fields.
- Toast: loading "Adding {name}…", success "{name} added" / "Employees see it under Learning now." The grid does not change (the list is fixed).

No edit, archive, delete or per-platform rotate action exists; "Rotate passwords" changes every shared-login platform at once and asks for no new values.

## Lifecycle and rules applied by the script

- Platform: listed (fixed). No draft, hidden or retired state; "Visible to every employee".
- Credential: masked → revealed (logged) → hidden (on toggle or leaving the page). Copy is logged with or without reveal. Rotation is one bulk action; the rotation line on the card does not change after it.
- Seats: "n of m" parsed from text; full at n ≥ m. Requests are a flash only; no request record, queue, approval or seat assignment exists, and nothing links the request to IT's approvals (`ITApprovals.dc.html`) or help desk.
- Learning time: a log row (date, course, platform, minutes). Goal 60 hours a year is fixed text; the ring, months and KPIs never update.

## Responsive behaviour

- Header actions wrap; KPI strip reflows as in the kit; tabs scroll sideways (`.ac-tabs`).
- Platform grid 3 → 2 columns at ≤1100px (L855); no rule for 1 column is drawn (the kit's ≤900px shell stacking still applies).
- My learning: two panels → one column at ≤1000px (L870); 11 month bars stay in one row.
- Access log keeps its 760px minimum and scrolls sideways; no card view.
- Log form is a 480px modal; Add platform a 520px drawer capped at `calc(100% - 24px)`.
- Reduced motion turns animations off (L235).

## Illustrative constants (not approved)

- Platforms (L2328-2332): Udemy Business "Team plan · 50 seats", "38 of 50 seats in use", Team login; Pluralsight "Skills Standard · 25 seats", "22 of 25 seats in use", Team login; Claude "Team plan · 30 seats", "30 of 30 seats · waitlist open", Work email (SSO); AWS Skill Builder "Free tier", Personal account ("Certification vouchers are reimbursed by L&D."); Microsoft Learn "Free", Work email (SSO). Vendor URLs, brand colours and descriptions.
- Sample credentials (usernames `learning@…`, `skills@…` and their passwords) and "Password changed 1 Dec 2026 by Suresh Babu": sample only, never to be reused.
- "IT changes passwords monthly"; "We review requests every Friday."; "You're number 4."
- Goal 60 hours a year; "59h", "6h 15m", "4 sessions", "15" free seats, "3 paid · 2 free"; monthly bars; "Best month was August with 9 hours."
- Suggestions and the four log rows (28 Nov, 21 Nov, 14 Nov, 2 Nov 2026; 95, 40, 130, 110 minutes).
- People: Divya Natarajan, Arjun Mehta, Meena Krishnan, Farhan Ahmed, Kavya Iyer, Suresh Babu: fictional sample data.

## Inconsistencies and open questions

- **Shared logins are undecided.** BR-LRN-001 (vendor terms, `BUSINESS_RULE_DECISIONS.md` L69; candidate `KNOWN-GAPS.md` C5) is Open, and the roadmap blocks the learning slice on it. If the answer is "B: personal seats only", the credential box, reveal, copy, rotate and access log all disappear.
- **Credential delivery:** the prototype holds clear passwords in the page; the candidate (L76) and PRD require a one-time fetch with an audit entry on Reveal or Copy. Not specified: whether Copy and Reveal are one fetch or two, whether the username is also fetched on request (the design shows it in clear on opening), re-mask timing beyond "when you leave the page", clipboard clearing, rate limits, and whether a reason is asked (the PAN reveal asks one, `people.yaml` L816).
- **Roles:** the matrix row "Learning platforms (Post-MVP)" (`ROLE_PERMISSION_MATRIX.md` L111) gives employee "V R o (shared login reveal)", it_admin "V C E a", and "—" to people_manager, project_manager, hr, payroll, finance_viewer and org_admin. The design shows the page to manager, hr and payroll (employee variant; hr and payroll have no nav entry but are in `shared`), and gives the admin variant to superadmin, a platform role, which would expose tenant credentials and the tenant's access log (the matrix: "Platform roles and tenant roles never mix", L15, and platform administrators have no access to tenant data, L28; support access follows PLAT-005 / BR-PLAT-002). Whether every employee-holding role may reveal (roles are per person, so a manager is also an employee) needs stating. "admin" in the export maps to `it_admin` (`navigation-flows.md` L22, L62); org_admin gets nothing.
- **Access log vs audit log:** the design's access log is its own table (who, platform, action, when, branch). The audit log (`listAuditEvents`, `audit.view`, scope all) is a separate surface; whether the access log is a filtered view of audit events or its own record, and its retention (BR-DATA-001), is open. The log has no export, date filter or IP/device detail.
- **Rotation:** "Rotate passwords" changes all shared passwords without asking for values; the real rotation happens at the vendor. Whether the HRMS stores rotated values entered by IT, records who rotated (the card's "Password changed … by …"), or reminds IT monthly ("IT changes passwords monthly") is not designed. There is no per-platform edit, so a changed password cannot be entered at all.
- **Add platform:** the "Shared password" field is a plain text input (shown on screen while typed); username/password are not required for "Team login" and not hidden for SSO; no seats, plan, logo, SSO text or edit/archive; "Visible to every employee" with no audience or branch choice.
- **Learning time:** the subtitle says time is logged "against Training & L&D", and `Timesheet.dc.html` has an internal project "ACUBE Internal · Training & L&D" (L1149, L1597), but the Learning log is a separate record in minutes with a platform and no approval; timesheet entries are hours in quarter-hour steps against an assigned project and are approved weekly. Whether learning time creates a timesheet entry, is counted twice, or is separate is not specified. The 60-hour yearly goal, its year (calendar or financial), and who sets it are not in the PRD or decisions: an invented-rule risk.
- **Seat requests and reimbursement:** "Request a seat" / "Join waitlist" are flashes; no seat-request workflow, approver or record exists. "Opening the L&D reimbursement form" and "Certification vouchers are reimbursed by L&D" point to a reimbursement path; the reimbursement defaults note "certification fees go to the manager, as no L&D step exists" (`BUSINESS_RULE_DECISIONS.md` L176), and "Books & learning" is a claim type (`DESIGN_SPEC_REIMBURSEMENTS.md` L79).
- **Fixed data:** KPIs, ring, months, caption, suggestions ("Based on your skills and projects": no recommendation logic exists) and "Free seats" are constants that the actions never change; "Last 30 days" sums all rows. The Announcements sample "Request one under Learning." refers to the Claude seats (`DESIGN_SPEC_ANNOUNCEMENTS.md` L59).
- **Vendor names:** the cards name real vendors (Udemy, Pluralsight, Claude, AWS, Microsoft) with their colours; whether the tenant enters them (Add platform) or the product ships a catalogue is not stated. External "Open" links leave the app; the URL field is unchecked (scheme allow-list needed).
- "Suggest a course" sends nothing anywhere (no L&D role or queue exists in the matrix).

## Build notes

Existing (facts, with references):

- No learning API or table exists: no learning, training or platform path in `openapi/src/paths/` and no such table in `db/migrations/`. `IMPLEMENTATION_DECISIONS.md` L812 lists Learning among menu items absent for lack of a contract operation.
- Audit: `listAuditEvents` (`openapi/src/paths/audit.yaml` L71-99; `audit.view`, scope all) and the append-only `audit_events` table (`db/migrations/00007_notifications_audit.sql` L61, "No secrets or sensitive values in details"); actions are registered in `app.application_audit_actions` (example: `employee.pan_revealed`, `00039_employee_pan.sql` L60). The access-log tab could be a filtered audit view if reveal/copy are audit actions.
- Reveal pattern to follow: `revealEmployeePan` (`openapi/src/paths/people.yaml` L810-843): POST, `security: *unsafe`, reason in the body, `x-acube-sensitivity: sensitive`, `x-acube-audit: employee.pan_revealed`; storage as application-sealed ciphertext with a display suffix (`00039_employee_pan.sql` L18-26). Encrypted secrets are also held for TOTP (`secret_ciphertext bytea`, `00004_identity_access.sql` L77; AES-256-GCM with associated data, `00013_two_step_context.sql` L5).
- Learning time: timesheets exist (`openapi/src/paths/timesheets.yaml`: `addTimesheetEntry` L206, `listMyTimesheetProjects` L175, `submitTimesheetWeek` L325; tables `timesheet_weeks`, `timesheet_entries` in `00026_timesheets.sql` L29-70). An entry needs a project the employee is assigned to (trigger, L106-109), hours in quarter steps up to 24 (L60-61) and a 1-120 character title (L59); there is no platform or minutes field. A "Training & L&D" internal project would need assigning to everyone.
- Reimbursement of vouchers/courses: reimbursements API and tables (`openapi/src/paths/reimbursements.yaml`, `00049_reimbursements.sql`) with a "Books & learning" type in the provisional defaults.
- Announcements exist for seat news (`announcements.yaml`, `00051_announcements.sql`).

New work it would need (only once BR-LRN-001 and the open questions are decided):

- Tables: `learning_platforms` (tenant, name, URL, sign-in method, description, seats used/total or unlimited, SSO/how-to text, status for hide-not-delete); a sealed credential store for team logins (username and password as application-sealed ciphertext, rotated-at and rotated-by, no clear value in any read model); `learning_time_entries` (employee, platform, course or topic, minutes, date) or a decided mapping to timesheet entries; optionally a yearly goal setting (once a goal is approved) and seat requests.
- API: list platforms (no secrets); a reveal/copy operation that returns one platform's credential once per request and writes an audit event (new actions such as `learning.credential_revealed` / `learning.credential_copied`), with a rate limit; create/update/hide platform and set/rotate credential (it_admin, `V C E a`); my learning log list/create; access-log list (or reuse `listAuditEvents` with an action filter, which today needs `audit.view` scope all); new permission codes (none exist for learning) in `app.default_role_permissions`, with the credential reveal marked sensitive.
- Security decisions to record first: encryption key and context for platform secrets, re-mask timeout, whether a reason is required, clipboard handling, exclusion of the platform role, and retention of access records (BR-DATA-001).
