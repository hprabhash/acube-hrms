# UX refinement tracker

**Started:** 2026-12-25, from the owner's brief "Professional UX, design fidelity, interaction and performance refinement". This tracker is the single record of the refinement.

**Source of truth:** the design export `docs/reference/design-2026-12-12-project/*.dc.html`. Where it conflicts with an approved decision of the 2026-12-08 candidate (security, accessibility, permissions, contrast, business rules), the decision wins and the conflict is recorded under IMP-074 (see `.project/implementation/DESIGN_2026-12-12_INVENTORY.md`).

## Audit (phase 1): done 2026-12-25

The audit compared every routed screen with its design page, statically: design CSS, structure, text and icons against the implementing components. Each audit file lists the routes and components it inspected, so coverage can be checked. Every finding cites the design line and the implementing `file:line`, and carries a status and an evidence column.

| Area | Design pages | Findings | File |
| --- | --- | ---: | --- |
| Sign-in, shell, dashboards, notifications, system pages | Login, ResetPassword, Activate, Main, HRDashboard, PMDashboard, Notifications, SystemPages | 49 | [audit/01-auth-shell-dashboards.md](audit/01-auth-shell-dashboards.md) |
| People, organisation, administration, platform | Employees, Profile, Organisation, Roles, Clients, Holidays, Settings, Integrations, Audit, Companies, SuperAdmin | 50 | [audit/02-people-org-admin.md](audit/02-people-org-admin.md) |
| Attendance, leave, approvals, timesheets, projects | Attendance, AttendanceAdmin, Leave, Approvals, Timesheet (and TimesheetMobile of 2026-12-08), MyProjects, Resources | 51 | [audit/03-time-projects.md](audit/03-time-projects.md) |
| Payroll, payslips, tax, loans, reimbursements | Payslips, Payroll, PayrollSettings, PayrollReports, Salary, Statutory, Declarations, ProofVerification, Loans, Reimbursements | 43 | [audit/04-payroll.md](audit/04-payroll.md) |
| Assets, help desk, announcements, onboarding, exits, appraisals, reports, handbook | Assets, AssetInventory, MyAssets, ITApprovals, Tickets, Announcements, Onboarding, Exits, Appraisals, Learning, Reports, Handbook | 98 | [audit/05-workplace-handbook.md](audit/05-workplace-handbook.md) |
| Motion, icons, busy states and layout shift (cross-cutting) | DesignSystem, Main | 53 | [audit/06-motion-icons-async.md](audit/06-motion-icons-async.md) |
| **Total** | 49 design pages, 134 app routes | **344** (67 High, 176 Medium, 96 Low, a few unrated) | |

UX-E-217 (Learning) is not a defect: the owner dropped the module on 2026-12-16 (item 23).

**Standing on 2026-12-27:** 285 Done, 52 Partial, 7 Gap, of 344 (counted from the Status column of the six files).

| File | Done | Partial | Gap |
| --- | ---: | ---: | ---: |
| 01 Sign-in, shell, dashboards | 45 | 4 | 0 |
| 02 People, organisation, administration | 36 | 14 | 0 |
| 03 Time and projects | 44 | 6 | 1 |
| 04 Payroll | 25 | 14 | 4 |
| 05 Workplace and handbook | 82 | 14 | 2 |
| 06 Motion, icons, busy states | 53 | 0 | 0 |

Every Partial and Gap row says in its Status cell what was built and what is left. What is left is, in every row, something the design draws and the product does not have: a figure or field the API does not serve, a feature that does not exist (API keys, report requests, favourites, a loaner request, scheduled report email), an export that needs a new permission under D-08, or a rule nobody has decided (a weekly timesheet target, a leave policy year, when to warn, VPF, asset recovery). None is drawn with invented data. They are listed for the owner under "Left for the owner" below.

## Root causes shared by many findings

Each audit traced most of its findings to a few shared components. Fixing these first closes findings across every module. After that, each module is worked through on its own.

| Unit | What it fixes | Findings (examples) | Status |
| --- | --- | --- | --- |
| R1 Motion system | Overlay animations that never ran (no utilities defined), the reduced-motion rule, one duration and easing scale | UX-F-001 to UX-F-016 | Done (40bdf1ed, 87267594): `app/motion.css`, documented in [MOTION_SYSTEM.md](MOTION_SYSTEM.md) |
| R2 Shared tabs with icons | The tab strip had no icon slot, a plain-text count and a full-width square underline; 18 hand-built strips copied it | UX-A-001, UX-B-001, UX-C-017, UX-D-014, UX-E-102, UX-F-017 to UX-F-029 | Done (87267594): every link tab must name an icon (type-checked); 13 hand-built strips moved onto the kit; `kit-tabs.test.tsx`. Segmented filters keep their own style, as in the design |
| R3 Busy pattern with zero layout shift | Busy buttons swapped "Saving…" labels (width changes), `disabled` dropped focus, there was no shared double-submit guard, and three busy helpers were copies of each other | UX-F-030 to UX-F-048 | Done for the shared parts (87267594): one `Busy`; FormDialog (133 dialogs) guarded and keeps focus; 15 inline label swaps replaced; `busy.test.tsx`. Open: messages that push the layout (UX-F-047, UX-F-048) |
| R4 Page header card and kit metrics | Header title weight (700 instead of 600), header cards, page container padding, card shadow, button size and radius | UX-A-006, UX-B-005 to UX-B-009, UX-C-046 to UX-C-051, UX-E-215 | Done for the kit (87267594): header card with a tabs slot (20 pages moved their tabs in), 600 title, card shadow, 32px buttons with the design's 4px radius (the candidate agrees on 32px; its 8px radius conflicts and the design wins on look, IMP-074). Open: page container padding (UX-A-006) |
| R5 Dialog scrim and drawers | Dark scrim instead of the light blurred scrim; long forms open as dialogs where the design uses side drawers | UX-A-015, UX-C-047 | Scrim done (87267594). Drawers: per module |
| R6 Skeletons in the final shape | 221 `LoadingRows` are 56px pulsing bars, whatever the shape they stand in for | UX-F-043 to UX-F-048 | Done for the shared parts (87267594): shimmer, row-shaped placeholders |

## Found during the refinement (outside the audit)

| Item | Finding | Status |
| --- | --- | --- |
| Q-1 Web lint gate | `pnpm lint` (ESLint 10) linted no TypeScript file: the shared config named no `.ts` or `.tsx` files, and the Babel parser failed on `.tsx`. The owner chose to add typescript-eslint (2026-12-25). The gate now parses TypeScript on its own TypeScript 5.9 (no type-aware rules) and runs the React hook rules, including the React Compiler rules. It reported 202 findings in 101 files; all are fixed. Eleven are line-level disables that state their reason: six brand marks kept as `img` (next/image does not optimise SVG), two error-page links that must load the page in full, two effects, and the loading hook whose dependency list is its contract (0f2efa04, 1347548b, 0e5a88f8, 9d2f4a85) | Fixed: `eslint .` reports nothing |
| Q-3 Toasts over a modal | An open Radix dialog hid the toaster from assistive technology and blocked its pointer events, so a toast fired over a sheet was not announced. The toaster is now excluded from the modal's aria-hidden, keeps pointer events, and a click in it is not an outside click (ea544d8a) | Fixed |
| Q-4 Data dictionary | The generator stopped on migration 00250's tables; groups and classes added, the dictionary regenerated at 00251 (4b71173b) | Fixed |
| Q-2 Sidebar icons | Five export icons are already taken by another item, and the menu keeps one icon per item. Team (UsersRound), Team reports (ChartColumnBig), Holiday calendar (CalendarDays), Loans & advances (HandCoins) and Audit log (ScrollText) keep theirs | Recorded |
| Q-5 TypeScript isolation check | The lint gate of Q-1 gave `packages/eslint-config` its own TypeScript 5.9.3 (typescript-eslint supports no TypeScript 7). The owner's decision of 2026-12-06 allows TypeScript 5 in `@acube/api-client` only, and `packages/api-client/scripts/check-typescript-isolation.mjs`, the first step of `openapi/scripts/check.sh`, fails on it. The check is not edited: it enforces an owner decision. Every later contract step passes when run on its own. Owner decision D-69 | Fixed by D-69 (2026-12-26): the check allows exactly the lint config's copy |
| Q-6 Pages wider than the screen | The browser suite at 390px (and the approvals inbox at 1440px) found pages wider than the screen. One cause: a block is never narrower than its longest unbroken content, so a header card's tab row counted at its unscrolled width (1,548px on the approvals inbox), and a long client, branch or leave type name in a one-line cell widened the dashboard, the timesheet, the holiday calendar and the reports page. Fixed at the kit: the header's tab row is contained, and every block of `PageMain` has `min-w-0`; and at the five screens where an inner grid repeated it (698cdc12) | Fixed |
| Q-7 Names that differ from the visible text | The suite's accessibility check (WCAG 2.5.3) found controls whose `aria-label` did not contain their visible text: the previous and next cards of the record sheets, the rows of the timesheet review, Return for correction, and the report library rows. Each is now named by its own text; the report row's hit area and focus ring are the whole row. The review's entries table, which scrolls sideways on a phone, can be reached by keyboard (7129c468) | Fixed |
| Q-8 Layout check measured a drawer mid-slide | `expectClean` measured the new side drawer while it slid in from past the edge. It now waits for entrances to end (animations that end, never more than two seconds) and measures the page at rest (698cdc12) | Fixed |
| Q-9 Stale database pins | The full database suite found three pinned lists that named neither the handbook draft audit actions of 00250 nor `app.audit_summary_today` of 00254 (tests 16 and 12), and test 205 pinned a policy's text that 00255 rewrote (433af25d, a6e9ad42, 25c550c6) | Fixed |
| Q-10 Icon line weight | About 420 icons were drawn at the icon library's default weight of 2, the shell's at the design's 1.75 (UX-F-030a, still open at the audit count). The library's provider around the whole app sets 1.75; an icon that names its own weight keeps it (f6a267d7) | Fixed |
| Q-11 Timesheet entries table on a desktop | Found in the visual baselines: at 1440 px the week's table was 830 px wide in about 790, so it scrolled sideways, each day's Add was cut at the edge and each row's delete was out of view; a long Jira reference (KRTPOSMODERNISATION-104251) spilled over the task description. The flexible columns' minimums are 20 px smaller, so the table fits, and the reference wraps inside its cell; a browser check fails on the old build (aa575b7b) | Done |
| Q-12 Dashboard layout shift | Found by the web-vitals check: after the dashboard was rebuilt to the design, it moved while loading (CLS 0.25 on a desktop, 0.20 on a tablet, 0.11 on a phone, against 0.1; it was 0.02 before the rebuild). The rows below the hero are now laid out hidden under one placeholder until every load in them has settled (3 s at most) and shown together; the next holiday's placeholder is the height of what replaces it; on a phone the role is held to two lines and cut after the second. Now 0.018, 0.077 and 0.003 (43fe2f21) | Done |
| Q-13 Who-is-on-shift reads | `/attendance/flags` spent most of its time in `app.employee_shift_days`, which looked each day up separately and was planned again on every call. Migration 00256 makes it one statement per call, results unchanged (6bf3ff9e), and the flag and overtime lists read shift days and work from home once per employee for all their months (d0098186). See the performance table | Done: every measured read under 75 ms on a quiet machine |
| Q-14 Retention reminder above the dashboard | For people who manage settings, the retention reminder appears above the hero once its load returns, which moved the whole dashboard down. It now heads the rows below the hero and is shown with them (5232c96b) | Done |

## Independent reviews

Codex was unavailable (usage limit until 2027-01-11), so each review was done by a separate reviewer with no part in the change, read-only. Every finding was assessed.

| Review | Findings | Outcome |
| --- | --- | --- |
| Backend (handbook, payslip, performance reads) | 5: the payslip showed the employee's primary account when no bank advice named one; a released hold still read "on hold"; migration 00250's Down left the guard and `file_id` changed; 00250 was edited in place; tall PDF table rows | 1, 2 fixed (542cf70f, migration 00253, db test 264); 3 fixed (08a692d9, round trip 250 to 253 checked); 4 recorded (rebuild local databases); 5 fixed (98a4c15f) |
| Web (kit, toasts, sheets, tabs) | 8: an exit sheet could show another exit's record; a toast over a modal could not be reached by keyboard; live regions filled before assistive technology saw them; a drawer's problem moved its buttons; a drawer closed on an outside click; the tab sweep did not show on an idle tab; Sign in again kept stale state; weak kit tests | 1 to 7 fixed (878021aa); 8 fixed, with a mutation check (4e437bd7). A follow-up audit of every record load fixed the help desk sheet and the onboarding preview the same way (3bc04893) |
| Security: migration 00255 (row security) | No Critical or High. It could not find a statement, kind of user or code path where the migration changes who reads or writes a row: 10,207 whole-table checks and 7,140 per-row write attempts across 16 kinds of session, identical but for which of two refusals is reported first on a multi-row write. One Medium: the migration holds an exclusive lock on 110 tables until it commits. Three Low: one vacuous assertion and blind spots in test 266's rule; a stale data dictionary | Medium: `lock_timeout` of 3 seconds set in the migration, with a note to run it at a quiet time. Low: test 266 rewritten (the rule is checked on nine sample expressions, the plan assertion now fails at 254); dictionary regenerated at 00255. 46 of the 110 tables have no rows in the demo seed, so for those only the text comparison stands (25c550c6) |
| Database: migration 00256 (shift days, a security-definer reader) | No Critical, High or Medium. All seven claims checked (equivalence through the exclusion constraints, the state settings join, the 63-day bound in every time zone, no error or row leaking for an employee the caller may not read, the catalog entry, the Down, the test's oracle). Three Lows: a plan-cache assertion tied to planner costs; the Havana assertion could pass on no rows; no lock timeout | The Havana assertion now needs rows and the migration sets the lock timeout; the plan-cache assertion is kept, as it holds the reason for the change |

## Owner decisions taken for this refinement

| Decision | Choice | Date |
| --- | --- | --- |
| D-66 Employee handbook as HTML | HTML reader with chapters, contents, search, print and a PDF per version; versions kept, never overwritten | 2026-12-25 |
| D-67 Handbook chapter reads | Recorded so employees see their own progress, and acknowledging waits for the updated chapters; HR sees only acknowledged or not | 2026-12-25 |
| Q-1 Lint gate | Add typescript-eslint as a development dependency, lint every TypeScript file and fix the findings | 2026-12-25 |
| D-68 Toasts | One toast per action, from loading to a detailed success or error, with actions such as Undo; written in the kit (Sonner's runtime style element is refused by the nonce CSP); top centre at 440px as the export draws it | 2026-12-25 |
| D-69 TypeScript 5.9.3 for lint parsing | Allowed for ESLint parsing only; the isolation check allows exactly `packages/eslint-config` (Q-5 closed; the contract check passes in full) | 2026-12-26 |
| D-70 Count chips on tabs | Add read-only count endpoints under each list's own permission, then the chips (UX-C-031, UX-D-014, UX-B-037) | 2026-12-26 |
| D-71 to D-76 | Keep 00255 and 00256; keep the manual changed mark; a toast for a late help desk refusal; build the six exports (D-08); fix the midnight clock-change day | 2026-12-26 |
| D-77 Figures the API did not serve | Add them as read-only fields or endpoints, each under the screen's existing permission, tenant-scoped and test-first; rows that need a new stored field, an undecided rule or a whole new feature stay recorded | 2026-12-27 |

## Owner decisions open

Two, recorded on 2026-12-27 with recommended defaults, to be asked one at a time (`.project/decisions/OWNER_DECISION_QUEUE.md`):

- D-78: the undecided rules behind nine rows (leave year, when the leave overview warns, a weekly timesheet target, VPF, asset recovery, per-section payroll settings, a ratings export, long leave, an asset request SLA).
- D-79: whether the new features and stored fields the design draws stay a backlog outside this refinement (each listed with its row).

Every row that is not Done waits for one of the two, or for a choice already kept on purpose (below).

## Left for the owner

The 59 audit rows that are not Done, by what each waits for. Each row's Status cell has the detail; a Partial row built under D-77 names what it now shows and what is still left.

| Waits for | Rows |
| --- | --- |
| A rule nobody has decided | Leave policy year (UX-A-024); when the leave overview warns (UX-A-035); a weekly timesheet target for the donut and "Left to log" (UX-C-009); VPF (UX-D-021); asset recovery (UX-E-110); per-tab saving of the payroll settings (UX-D-026); exporting ratings (UX-E-407) |
| A new stored field (out of scope under D-77) | The profile's presence dot and profile strength (UX-B-016, UX-B-019); a branch's head-office flag (UX-B-026); audit Result, IP address, before and after values, client and linked events (UX-B-041, UX-B-042); the run reference and attendance-lock date (UX-D-023); an announcement's icon (UX-E-214); when an asset request closed, for resolution time (UX-E-119) |
| Built under D-77, with a part that needs a rule or feature | HR KPI split: "Active" leaves out long leave, an undefined rule (UX-A-033); On duty and early departures in attendance today (UX-A-034); Open roles on a branch needs recruitment (UX-B-026); sensitive events and categories (UX-B-039, UX-B-040); Remind on team attendance (UX-C-030); asset sort, group and card view, new list features (UX-E-104) |
| A feature that does not exist | Email a payslip to me (UX-D-006); payslip templates (UX-D-027); scheduled report email (UX-D-032); the compliance calendar (UX-D-038); API keys (UX-B-037); inviting a user from Users and roles (UX-B-033); a loaner request and SLA (UX-E-114, UX-E-118); a report request and favourites (UX-E-414, UX-E-415); the handbook's "Most re-read" and progress for HR, ruled out by D-67 (UX-E-008); per-department and appraiser reminders (UX-E-406, UX-E-413); an attendance policy document (UX-C-032); Remind pending for declarations (UX-D-039); Learning, dropped by the owner (UX-E-217) |
| A backend capability | "₹" and Indian scripts in PDFs need an embedded font in the PDF writer (UX-D-011); provider tile colours need new tokens in the pinned token file (UX-B-038) |
| A design choice kept on purpose | Leave types stay a table (UX-C-034); the leave type stays a select (UX-C-038); the reject reason stays in its dialog (UX-C-021); components are earnings and deductions only (UX-D-029); one challan list inside the tracker (UX-D-037); "Self score" is not in the simple appraisal (UX-E-409) |
| Kept as built: cursor paging | The directory and the audit log page by cursor, so one Show more stands for previous and next (UX-B-009) |
| Mixed: the screen is rebuilt, and one panel or tool of it waits for data the API does not serve (each row says which) | UX-B-032, UX-B-035, UX-C-019, UX-D-013, UX-D-020, UX-D-031, UX-D-034 to UX-D-036, UX-E-109, UX-E-120 |

## Performance (phase 6)

See [performance/BASELINE_2026-12-25.md](performance/BASELINE_2026-12-25.md). The harness is `apps/api/internal/perf/latency_integration_test.go`, run with `ACUBE_PERF=1`.

| Item | Before | After | Status |
| --- | --- | --- | --- |
| `/attendance/flags` p50 / p95 | 1164 / 2256 ms | 34.5 / 38.6 ms without statistics and 38.8 / 41.7 ms with them on a quiet machine (follow-up 5: memo and batching 6758c58a, 00256 6bf3ff9e, months read once d0098186) | Done: under 75 ms on a quiet machine; 63 to 195 ms under load |
| `/attendance/overtime` p50 / p95 | 254 / 461 ms | 19.3 / 31.9 ms without statistics on a quiet machine (follow-up 5) | Done |
| Tax proofs, declarations, policies, policy settings (follow-up 3, 2c357d1e): each input read once per request | `/payroll/tax-proofs` 415, `/me/tax-proofs` 283, `/payroll/tax-declarations` 213, `/policies` 200, `/policy-settings` 94 ms p95 | 94, 58, 53, 33, 43 ms p95 on the test database without planner statistics; 75, 17, 23, 20, 23 ms with statistics | Done for four of the five; `/payroll/tax-proofs` is at the line |
| Reads that were over 75 ms p95 after follow-up 3: gratuity, salary-structure and tax-declarations reports, saved reports, payroll runs, tax proofs, my attendance days | 161, 125, 118, 107, 104, 94, 82 ms p95 without statistics | 12.9, 16.3, 14.0, 29.3, 5.0, 24.3, 29.5 ms p95 without statistics; 9.6, 7.7, 8.8, 15.1, 4.3, 12.2, 9.6 ms with them, on a quiet machine (follow-up 4) | Done: migration 00255 runs each policy's permission check once per statement (25c550c6), reviewed independently; for the owner to accept |
| `/audit-events/summary` p50 / p95 | 74.0 / 88.3 ms (two queries, under load) | 5.0 / 5.8 ms without statistics, 2.8 / 3.6 ms with them (one function, migration 00254, 0225488d) | Done |
| All measured reads, quiet machine, 2026-12-26 | | 147 endpoints; median p95 6.0 ms without statistics and 3.6 ms with them; one endpoint over 75 ms in each run | `/attendance/flags` is the one over target |
| All measured reads, quiet machine, after follow-up 5 | | 147 endpoints; median p95 3.2 ms without statistics and 2.9 ms with them; none over 75 ms in three runs | Done |

## Progress log

- 2026-12-25: audit done (344 findings); motion system R1 started; attendance memo committed.
- 2026-12-25: the R1 to R6 shared foundations committed (87267594); the handbook database layer (00250) and its tests pass; the timesheet and the handbook API are in progress.
- 2026-12-25: shared foundations and the shell. The kit's metrics (pill, card, page container) and the shell are now the export's: page art, panels and gutters, the sidebar states, wordmark, account menu, palette, glass, shortcuts dialog and the system stage (2bc3506c, 576cea96). One motion feel: page entrance, sidebar glide, spring switch, eased hovers (a58fbedb). Busy buttons give focus back (3f745cfa); refetches show a sweep and mark the page busy (099c5d03); a dialog's problem no longer moves its fields (a59e90bd).
- 2026-12-25: features. The timesheet rebuilt to the export (9f230104, 323b4bb0). The HTML versioned handbook: database, API, PDF per version, reader, draft editor and publishing (5c20cce0, 902e93cf, c0260d3c). The payslip: API facts, PDF, the library and the slip (53262bac, 5fbfe2e9). Toasts in every module (d6f098e5, 04094b3a, cba054ec). Design conflicts recorded under IMP-074 (017bfe81).
- 2026-12-25: module audit rows are being closed by module (dashboards and reports; people, organisation and administration; time and projects; payroll; assets, help desk and announcements; onboarding, exits, appraisals and policies), and the slow reads by one backend pass.
- 2026-12-26: independent reviews of the backend and of the kit, every finding fixed or recorded (542cf70f, 08a692d9, 878021aa, 3bc04893, 4e437bd7). Nine read-only API additions for figures the screens needed (fd9d6bed), and the screens that use them: the profile and directory, organisation, holidays and settings, assets, corrections, projects and the run header, the dashboards, notifications and the audit log (095f6367, b829b2a7, 086d2452, 101ebe15). Icons at one line weight (f6a267d7).
- 2026-12-26: performance. The audit summary in one function (00254, 0225488d) and each policy's permission check once per statement (00255, 25c550c6), after an independent security review. On a quiet machine 146 of 147 measured reads are under 75 ms at p95; `/attendance/flags` is not.
- 2026-12-26: verification. Web unit tests: 2,477 of 2,478 passed in the whole run, the one failure a load timeout that passes alone; the tests touched since pass. Database suite at 255: 278 of 279, the one failure a stale pin, fixed. The mock browser suite at desktop-light and mobile-light, in six batches: first 25 failures in batch 1 alone, from four shared causes (Q-6 to Q-8 above and stale specs); after the fixes all six batches pass, 475 tests, 13 skipped by their own viewport rules (698cdc12, 7129c468).
- 2026-12-26 (afternoon): the full Go suite at 255 passes (72 packages). Migration 00256 and the batched prefetch (Q-13), reviewed; the full database suite passes at 256, as do the attendance, approvals, serve, perf and isolation integration packages.
- 2026-12-26: visual regression (phase 8): `e2e/visual.spec.ts`, 17 screens in all six projects, 102 baselines, each reviewed before commit; a second run compares all 102 (660a8fe5). The baselines found Q-11; the Today card is masked (its times come from the mock server's clock).
- 2026-12-26: the web-vitals check (`E2E_VITALS=1`) found Q-12; all 12 measurements now pass (LCP 748 to 1,548 ms, INP 32 to 152 ms, CLS at most 0.077).
- 2026-12-26: the real-API journeys, 49 files on desktop and phone in three batches: 24 tests failed (12 journeys, each on desktop and phone) on steps that read outcomes the refinement moved into toasts, renamed controls and a row named by what it shows; the journeys follow the screens now and every one passes (96c484fb).
- 2026-12-26: final gates: web unit tests 293 files, 2,488 tests, all pass; `tsc` clean; `pnpm lint` 3 of 3; contract checks pass but the TypeScript isolation step (D-69, open); gofmt and go vet clean.
- 2026-12-26: the mock browser suite at desktop-light and mobile-light on the final build: all six batches pass, 476 tests, 14 skipped by their own viewport rules.
- 2026-12-26: final latency, quiet machine: none of 147 reads over 75 ms in three runs (median p95 3.2 ms; `/attendance/flags` 37.8 to 41.7 ms). Follow-up 5 in the performance document. The final report: [UX_REFINEMENT_FINAL_REPORT.md](UX_REFINEMENT_FINAL_REPORT.md).
- 2026-12-26 (evening): UX-B-049 done (a068d8f2): a filtered list that matches nothing says so where its rows would be, through the kit's NoMatch, on the eight screens that still drew a second card; visual regression 102 of 102 and the specs of the changed screens pass. The tab count chips are moved to "A count the API does not serve" after checking the contract: no count endpoint exists for them.
- 2026-12-26 (evening): UX-E-106 done: the devices table to the design's columns; asset specs and visual regression pass, the six assets baselines retaken after review.
- 2026-12-26 (evening): D-69 answered and done (2e1145f0): the contract check runs in full. D-70 answered and done: the corrections list's first page carries its total (b88a6083), and the count chips are on HR attendance, My payroll and Integrations (fc96e510). Isolation, serve, contract and attendance Go packages, the contract check, the specs of the three pages, the attendance and tax-proofs real-API journeys, visual regression (102) and web vitals (12) pass. UX-C-031 done; UX-D-014 and UX-B-037 keep their unbuilt tabs and API keys.
- 2026-12-26 (evening): D-76, a day kept at a midnight clock change (00257, c6347808); D-75, the seven list exports: directory, my month of attendance, my project hours, tax declarations for TDS, payroll claims, the loan recovery schedule and asset requests (00258; POST .../exports), each a private audited CSV file with its own permission held by no role by default, read through the list's own access check; the header buttons say their outcome in one toast. UX-B-011, UX-C-023, UX-D-041 and UX-D-043 Done; UX-D-039 Partial (Remind pending is a separate feature). Standing 277/58/9.
- 2026-12-27: D-77, the figures the API did not serve, each a read-only field or endpoint under the screen's own permission, tenant-scoped and test-first: who holds a role (UX-B-034, 00259, bbb1d4f9); the statutory registrations on payroll settings (UX-D-028, 00260, ac2ed408); an employee's own attendance rules (UX-C-026, 81144835); balance after a leave request (UX-C-022, c1cfc15c); hours this financial year (UX-C-039, 3d6e312d); team attendance today (UX-C-030, b210564b); today's in-office, working-from-home and on-leave split (UX-A-034, 2a8ac768); the employee an audit event is about, named only to a reader who may view their record (UX-A-037, 2403bf23); the profile's documents count (UX-B-018, d0aa71a5); the asset request insight row (UX-E-119, a72880b6); retention in the audit log's key figures (UX-B-039, f9faeda0). UX-B-031 was already Done (b829b2a7). Standing 285/52/7.
- 2026-12-27 (early morning): the person avatar on its own colour from the design's palette (UX-B-013) and "Showing n of N" under Departments, Designations and Grades (UX-B-009) (fb29177e); organisation, employees and people overview specs 54 pass; visual regression 102 of 102 after the employees baselines were retaken. D-78 and D-79 recorded for the remaining rows.
- 2026-12-27 (night): final gates after D-77. Full Go suite at 260: 72 of 72. The review of D-77 (no authorization or isolation gap) led to 00261 (set-based today split and last sign-in, test 271), insights on the first page only and no balance after for a decided request (13759b9c and the leave fix). Database suite at 261: 271 of 272, test 267's date-moving ranges fixed and passing alone; the Down guards of 00259 to 00261 added. Web unit tests 300 files, 2,527 pass; tsc and lint clean; contract checks pass. Mock specs of the changed screens 126 pass on desktop and phone; visual regression 102 of 102 after six date-dependent baselines were retaken. Latency: the first run found /audit-events at 2,072 ms from the new subject lookup, fixed to 3.6 ms; then none of 147 reads over 75 ms (median p95 7.0 ms).
- 2026-12-26 (night): final gates after D-75 and D-76. Web unit tests: 2,511 of 2,513 in the whole run; the two failures were load timeouts in hr-onboarding.test.tsx, whose 23 tests pass alone. Full Go suite at 258: 71 of 72 packages, and access passes after its catalogue pin moved to 72 codes (1b2c79ca). Full database suite at 258: 269 tests pass. Contract checks pass; tsc and lint clean; the mock specs of the changed screens pass on desktop and phone; visual regression 102 of 102. A read-only security review of the exports found nothing significant (recorded in the final report).
