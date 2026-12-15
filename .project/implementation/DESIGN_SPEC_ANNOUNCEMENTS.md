# Announcements: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/Announcements.dc.html`, 1,982 lines), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv` L23): row 03-07 "Announcements", group HR, file `project/Announcements.dc.html`, route `/hr/announcements`, roles `hr`, screenshot `03-07_announcements.png` (desktop, tablet, mobile), notes `06-modules/hr.md`; that notes file does not exist in the candidate (`06-modules/` has no `hr.md`), and no candidate module note covers announcements beyond `06-modules/notifications.md` L11 (announcements listed as a notification event) and `05-interactions/navigation-flows.md` L56 (HR › Organisation includes "Announcements"); `SCREENS.md` L32 lists 03-07 for HR in all three sizes. Canvas tile "HR — announcements" (`canvas.json` L371-380). The file holds one view only: the HR authoring list (`shared:["hr","superadmin"]`, default role `hr`, L1966). Any other stored role falls back to the HR view (`baseVals` L1525-1526). Only the hr nav set links it ("Organisation" group, L1445); the superadmin nav does not. There is no employee reader view, no detail sheet and no dashboard widget showing announcements in `Main.dc.html`, `HRDashboard.dc.html` or `PMDashboard.dc.html` (their only hits are the hr nav entry, Main L1388 / HRDashboard L1297, and the `megaphone` icon path, Main L1366 / HRDashboard L1275 / PMDashboard L1252). Scope: business rule BR-SCOPE-001 (`.project/BUSINESS_RULE_DECISIONS.md` L46) records announcements as post-MVP.

Every title, body, audience, date, time, read count, headcount, read rate and branch in the design is illustrative sample data, not approved content or configuration. No business rule covers announcement targeting, scheduling, read tracking, retention or archive. A build must take branches and audiences from tenant data, compute counts, and label sample data (X-32). See "Illustrative constants" at the end.

## Anchors

- Page `.ac-page` L1025; support-view banner (superadmin in another tenant) L1026; header L1028-1038 (h1 L1030, subtitle L1031, actions L1033-1037).
- KPI strip `.np4` L1039 (one line: label, value, sub-text per card).
- Announcement list L1040-1052: card `article.npcard` L1042-1050 (icon tile L1043, title row with "Pinned" chip and status badge L1045, body L1046, meta row L1047, Pin/Unpin and Archive buttons L1049).
- Form drawer/modal (kit) L1056-1120 (head L1060-1066, tabs L1067-1071 unused, body grid L1072-1112, field types: input L1076-1083, select L1084-1090, textarea L1091-1094, choice segment L1095-1100, toggle switch L1101-1106, hint L1107, error L1108, note L1111, footer L1113-1117).
- Record sheet (kit) L1121 onwards: present in the template but never opened (no `sheetVals` call in `Component`).
- Toast region (`aria-live="polite"`) L1326-1350 (toast L1328, actions L1342-1347).
- CSS: `.np4` grid L822; `.npcard` L828-829 (hover L829); media queries L842-843 (`.np4`), L204 (shell), L162, L326, L341, L364 (kit table/selection, unused here); reduced motion L235.
- Script: role, nav and branches `NAVSETS` L1431-1463 (hr L1442-1447), `ME` L1464-1471 (hr "Priya Venkatesh", L1467), `ORG` L1474-1475, `BRANCHES` L1476, `BRCODE` L1477, `ORG_WIDE` L1478, `TENANTS` L1479; `baseVals` L1518-1547 (role fallback L1525-1526); `toastView` L1642-1658; `toastRun` L1663-1675; `flash` L1676-1679; `TONE` L1681-1682; `kpi` L1714-1716; `acts` L1717-1723; `drawerVals` L1851-1886 (required message L1857, modal-or-drawer rule L1872, widths L1877, save L1880-1885); `openDrawer` L1950; data `POSTS` L1957-1961, `STT` L1962.
- `class Component` L1963-1978: page config L1966; posts state L1967; header action L1968; KPIs L1969; card view-model, Pin and Archive L1970-1972; form spec L1973-1975.
- Related elsewhere: `Settings.dc.html` L2134-2137 ("Home dashboard" card list, "Message from the CEO" toggle "Edited under Announcements", L2135); `Integrations.dc.html` L2282 (notification template "Announcement"); `Employees.dc.html` L2233 (bulk "Announce" on selected employees).

## Shared frame

- Breadcrumbs "Organisation › Announcements" (L1966). Header is a plain flex row (not the `.ig-hcard` header card of other screens): h1 "Announcements" (24/32, 600, letter-spacing -.01em, L1030); subtitle (13px muted) "Notices for everyone or specific branches. They appear on the dashboard and in notifications." (L1031). Title block `flex:1 1 360px`; the row wraps.
- One action (L1968): "New announcement" (primary, plus icon, 32px, 14px padding, 600) opens the form with "Who should see it" = "All branches" and "When" = "Publish now" preset.
- No header tabs, no search, no filters, no segments, no sort, no table, no pagination, no empty state.
- Status badges (`STT`, L1962; rendered L1045): "Published" ok (success), "Scheduled" info, "Draft" neu (surface-2 / fg-2). Pill 22px high, 11px radius, 11px/600, 6px dot. "Pinned" chip: same pill, primary-soft / primary-soft-fg, no dot, shown before the status badge.
- Superadmin in another tenant sees the support banner "Support view · {tenant}" / "You're seeing this company's data as Super admin. Every action is recorded in their audit log." with "Exit support view" (L1026).

## HR view (only view; also superadmin and any other stored role)

KPIs (L1969), computed over the current list except the read rate. Card: card bg, border, 10px radius, shadow, 14px 16px padding; label 12px muted; value 22px/700 (fg); sub-text 12px in `dc` colour.

| Label | Value (sample) | Sub-text | Tone / colour |
|---|---|---|---|
| Published | count of status Published = 3 | "Last 30 days" | sub muted (kpi tone "pri", not rendered) |
| Scheduled | count of Scheduled = 1 | "Goes out automatically" | sub muted |
| Average read rate | "78%" (hard-coded) | "Within 48 hours" | sub in success colour (kpi tone "ok") |
| Drafts | count of Draft = 1 | "Not visible yet" | sub muted |

The `kpi()` tone icon and background are computed but this template (L1039) uses only label, value (fg) and sub-text colour.

### Announcement list (L1040-1052, L1970-1972)

- Vertical stack, 12px gap, one `article.npcard` per post (16px padding, 12px radius, border, card bg, shadow; hover border-strong plus shadow), laid out as a row, items top-aligned, 14px gap.
- Left: 40px icon tile (12px radius), always surface-2 / fg-2 whatever the status, icon from the post (`palm`, `receipt`, `star`, `triangle`, `cap`; new posts `megaphone`), aria-hidden.
- Middle: title row (h3 14px/600, then "Pinned" chip if pinned, then status badge); body paragraph (13px, line-height 1.55, fg-2, full text, no truncation or "read more"); meta row (12px muted, gaps 6px 14px, wraps): audience, "when" text, read text.
- Right: two ghost buttons (28px, 10px padding, 12px/600, border-strong): "Pin" / "Unpin" (label follows the pinned flag) and "Archive". Shown on every post whatever its status. No aria-label beyond the visible text (the post title is not in the accessible name).
- Order: array order. Seed puts the two pinned posts first; toggling Pin does not re-sort; new posts are prepended.
- Pin/Unpin (L1972): flips the pinned flag in place. No toast, no limit on pinned posts, no confirmation.
- Archive (L1972): removes the post from the list immediately (no confirmation), then `flash` toast (success) title "Archived", description = the post title, action "Undo" which restores the whole list as it was before the archive. No archived list, filter or restore screen exists.
- No open, edit, duplicate, publish-draft, cancel-schedule, reschedule, delete, preview or "who read it" action.
- Seed posts (L1957-1961):

| Title | Body (verbatim) | Audience | When | Read | Status | Pinned | Icon |
|---|---|---|---|---|---|---|---|
| 2027 holiday calendar is out | "Each branch has its own list. Christmas falls on a Friday, so it's a long weekend. Add every holiday to your calendar from Holidays." | All branches | Published today | 142 of 228 read | Published | yes | palm |
| Investment proofs due 15 January | "Upload proofs for 80C, HRA and home loan interest under Payroll › Proof submission. Unverified declarations won't reduce your TDS from January." | All branches | 1 Dec 2026 | 188 of 228 read | Published | yes | receipt |
| Appraisal self-reviews open | "Submit your FY 2026 self-assessment by 15 December. Your manager reviews it by 22 December." | Eligible employees · 214 | 1 Dec 2026 | 170 of 214 read | Published | no | star |
| Power maintenance, Coimbatore office | "The office will run on backup power from 08:00 to 12:00 on Saturday. Please shut down desktops on Friday evening." | Coimbatore | Scheduled for 4 Dec, 17:00 | — | Scheduled | no | triangle |
| New Claude Team seats available | "Ten more seats were added to our Claude plan. Request one under Learning." | Engineering | Draft | — | Draft | no | cap |

## Form ("New announcement", L1973-1975)

- Six non-heading fields, so the kit renders a right-hand side drawer (520px, height 100% minus 24px, 12px margin, 16px radius) over a scrim (L1872, L1877); Esc, scrim click and the close button ("Close", aria-label) dismiss it. Body is a 2-column grid (gap 16px 12px); every field spans both columns. No form tabs, no note box.
- Title "New announcement"; sub "Shows on the dashboard and as a notification".
- Fields (labels 13px/600, required " *" in error colour; inputs 38px, 8px radius, surface-2):
  1. "Title" * text input, no placeholder, no length limit.
  2. "Message" * textarea (3 rows, vertical resize), no placeholder, no length limit or counter, plain text (no rich text, links, attachments or images).
  3. "Who should see it" * segmented radiogroup (`role="radiogroup"` labelled by the label): "All branches", "Chennai HQ", "Coimbatore", "Bengaluru", "Hyderabad", "Pune". Single choice. Preset "All branches".
  4. "When" * segmented radiogroup: "Publish now", "Schedule". Preset "Publish now". Choosing "Schedule" reveals no date or time field.
  5. "Pin to the top" switch row (`role="switch"`), off by default.
  6. "Also send by email" switch row, off by default.
- Validation (L1857), shown only after a submit attempt, under the field in error colour with `role="alert"`, input border turns error: empty required → "{Label} is required.", that is "Title is required." and "Message is required." ("Who should see it is required." and "When is required." exist in logic but cannot appear, both being preset and having no clear option). A whitespace-only value counts as empty. No other check (length, duplicate title, schedule time in the past). The textarea carries no `aria-invalid` (L1093), unlike inputs and selects.
- Footer (glass, L1113-1117): left text "Pinned posts stay at the top of everyone's dashboard."; "Cancel" (ghost); "Publish" (primary, check icon). The submit label stays "Publish" when "Schedule" is chosen. There is no "Save as draft" button.
- Submit (L1975): drawer closes; toast loading "Publishing…" (or "Scheduling…" when "When" = "Schedule"), after 1,100ms success "Announcement published" (or "Announcement scheduled") with description "Visible to {audience}." The new post is prepended with: title, body, audience, when "Published just now" (or "Scheduled"), read "0 read" (also for scheduled), status "Published" (or "Scheduled"), pinned from the switch, icon megaphone. The email switch is not stored or reflected anywhere. No error path is drawn.

## Detail sheet / reader

None. The kit's record sheet markup is in the file (L1121 onwards) but nothing opens it. There is no announcement reader, no per-post read list, no acknowledgement and no employee-facing view in this file.

## Lifecycle and rules applied by the script

- States shown: Draft ("Not visible yet"), Scheduled ("Goes out automatically"), Published. Removal is "Archive", which deletes the post from the list (Undo only while the toast lasts); no "Archived" or "Expired" state is shown.
- Transitions drawn: create → Published ("Publish now") or → Scheduled ("Schedule"). Not drawn: create Draft, Draft → Published/Scheduled, Scheduled → Published (implied by "Goes out automatically"), Scheduled → cancelled, edit after publish, unpublish.
- Who: the HR role (and superadmin; any other stored role falls back to the HR view) authors, pins and archives. Who reads: "everyone" per the subtitle ("They appear on the dashboard and in notifications"); no reader screen is designed here.
- Targeting: one branch or "All branches" in the form. Seed audiences also show "Eligible employees · 214" and "Engineering" (a department), which the form cannot produce. No per-person, department, role or employment-status targeting in the form. `Employees.dc.html` L2233 has a separate bulk "Announce" on selected employees (toasts "Sending to {n} people…" → "Announcement sent" / "Delivered by email and in-app notification."), with no form for its content.
- Pinning: boolean; footer copy says "Pinned posts stay at the top of everyone's dashboard."; the HR list itself does not sort by it. No pin expiry or pin limit.
- Scheduling: a "Schedule" choice with no date/time input; seed shows "Scheduled for 4 Dec, 17:00". Time zone not shown.
- Expiry: none (no end date, no auto-archive).
- Read receipts: per post "{read} of {audience size} read" for published posts, "—" for scheduled and drafts, "0 read" on new posts; KPI "Average read rate" 78% "Within 48 hours". How a read is counted (opened notification, dashboard view, explicit open) is not shown. No acknowledgement ("I have read") control.
- Comments and reactions: none.
- Notification and email: subtitle and form sub say announcements show as a notification; "Also send by email" is optional per post. `Integrations.dc.html` L2282 defines the notification/email template: id "announce", group "Company", name "Announcement", trigger "When HR publishes an announcement", icon "mega", tone info, subject "{title}", heading "{title}", sample body "The office will be closed on Thursday, 25 December for Christmas. Attendance and timesheets will treat it as a holiday.\n\nWishing you and your family a joyful season.", button "Read announcement", path "announcements", reason "HR sends company announcements to everyone." Candidate `notifications.md` L11 lists announcements as an event; L10 says preferences are per category (in-app, email, Teams).
- Dashboard: `Settings.dc.html` L2134-2135 "Home dashboard" ("Cards HR controls on everyone's dashboard.") has a "Message from the CEO" card toggle (on) with hint "Edited under Announcements", but this file has no CEO-message editor and no dashboard file draws an announcements or CEO card.
- Audit: nothing shown except the superadmin support banner ("Every action is recorded in their audit log.").

## Responsive behaviour

- KPI strip `.np4`: 4 columns; 2 columns at ≤1100px; 1 column at ≤720px (L822, L842-843).
- Header row wraps (title block min 360px basis, actions flow below).
- Cards: no media query; icon, text and the two buttons stay in one row at every width (text column `min-width:0`, meta row wraps). Not determinable whether buttons should move below on phones.
- ≤900px: app shell stacks (sidebar on top) (L204). Drawer `max-width: calc(100% - 24px)`.
- Reduced motion turns animations off (L235).

## Illustrative constants (not approved; no business rule exists; module is post-MVP per BR-SCOPE-001)

- Branch list "All branches", "Chennai HQ", "Coimbatore", "Bengaluru", "Hyderabad", "Pune" (`BRANCHES` L1476 with headcounts 412 / 186 / 74 / 96 / 38 / 18).
- Read counts "142 of 228", "188 of 228", "170 of 214"; audience "Eligible employees · 214"; department audience "Engineering"; average read rate "78%" "Within 48 hours"; KPI window "Last 30 days".
- Dates and times: "Published today", "1 Dec 2026", "Scheduled for 4 Dec, 17:00", "08:00 to 12:00 on Saturday", "15 January", "15 December", "22 December", "FY 2026".
- Post content (holiday calendar, investment proofs and TDS, appraisal self-review, Coimbatore power maintenance, "Claude Team seats") is sample text; the TDS/80C/HRA wording is not an approved tax rule.
- People: Priya Venkatesh (HR user, L1467): fictional sample data.

## Inconsistencies and open questions

- Draft: KPI "Drafts" and a Draft seed post exist, but the form has no "Save as draft" and no way to publish a draft.
- Scheduling: "Schedule" has no date/time input; the new post's "when" is just "Scheduled"; the submit label stays "Publish". Time zone, minimum lead time, and editing or cancelling a scheduled post are not specified.
- Targeting: form offers branches only; seed shows "Eligible employees · 214" and "Engineering". The subtitle says "everyone or specific branches". Multi-branch selection, departments, roles and individuals are not specified. `Employees.dc.html` L2233 "Announce" to selected people has no matching form or record here.
- Pinning: footer says pinned posts stay on top of "everyone's dashboard", yet no dashboard file shows announcements; the HR list does not sort pinned first. Pin limit and pin expiry not specified.
- Dashboard: `Settings.dc.html` L2135 says the "Message from the CEO" card is "Edited under Announcements"; no such editor exists in this file.
- Read tracking: read definition, the 48-hour window and the denominator are not specified; "Average read rate" is hard-coded; new scheduled posts show "0 read" rather than "—". Denominator 228 (tenant "Enterprise · 228 people", `TENANTS` L1479) conflicts with the 412 people of `BRANCHES` and "6 branches · 412 people" (L1544).
- "Published" KPI is labelled "Last 30 days" but counts every published post.
- Archive deletes the post; no archived list, restore after the toast, retention period or audit trail. No confirmation for archive. Archive and Pin are offered on drafts and scheduled posts.
- Email: "Also send by email" is not stored; whether employees' notification preferences (candidate `notifications.md` L10) can suppress announcement email is not specified.
- No edit, no detail view, no employee reader, no acknowledgement, no comments or reactions, no attachments, no rich text, no expiry date.
- Roles: mapping row 03-07 gives `hr` only; the file also allows superadmin (no nav entry) and silently shows the HR authoring view to every other stored role. Who may read, and whether managers may post to their teams, is not specified.
- Mapping notes point at `06-modules/hr.md`, which is missing from the candidate.
- Accessibility: Pin/Archive buttons have no accessible name naming the post; the textarea lacks `aria-invalid`; the candidate requires error text linked by `aria-describedby` (`07-developer-handoff/accessibility.md` L91), which the kit markup does not do. The candidate wins (accessibility).
- Sample text: "Christmas falls on a Friday" in a "2027 holiday calendar" post: 25 Dec 2027 is a Saturday (25 Dec 2026 is a Friday). Candidate X-32 requires sample data to be labelled; the HTML has no label. X-32 wins.
- Not determinable from the file: multi-tenant scoping beyond the support banner, character limits, localisation, ordering of the employee feed, notification timing for scheduled posts, and whether archived posts disappear from employees' notifications.
