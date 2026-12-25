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
| Q-5 TypeScript isolation check | The lint gate of Q-1 gave `packages/eslint-config` its own TypeScript 5.9.3 (typescript-eslint supports no TypeScript 7). The owner's decision of 2026-12-06 allows TypeScript 5 in `@acube/api-client` only, and `packages/api-client/scripts/check-typescript-isolation.mjs`, the first step of `openapi/scripts/check.sh`, fails on it. The check is not edited: it enforces an owner decision. Every later contract step passes when run on its own. Owner decision D-69 | Open (D-69) |

## Owner decisions taken for this refinement

| Decision | Choice | Date |
| --- | --- | --- |
| D-66 Employee handbook as HTML | HTML reader with chapters, contents, search, print and a PDF per version; versions kept, never overwritten | 2026-12-25 |
| D-67 Handbook chapter reads | Recorded so employees see their own progress, and acknowledging waits for the updated chapters; HR sees only acknowledged or not | 2026-12-25 |
| Q-1 Lint gate | Add typescript-eslint as a development dependency, lint every TypeScript file and fix the findings | 2026-12-25 |
| D-68 Toasts | One toast per action, from loading to a detailed success or error, with actions such as Undo; written in the kit (Sonner's runtime style element is refused by the nonce CSP); top centre at 440px as the export draws it | 2026-12-25 |

## Owner decisions open

| Decision | Question | Recommended |
| --- | --- | --- |
| D-69 TypeScript 5.9.3 for lint parsing | May `packages/eslint-config` carry TypeScript 5.9.3 for ESLint parsing, beside the API client's copy for code generation? | Yes, for parsing only, and the isolation check allows exactly that second package |

## Performance (phase 6)

See [performance/BASELINE_2026-12-25.md](performance/BASELINE_2026-12-25.md). The harness is `apps/api/internal/perf/latency_integration_test.go`, run with `ACUBE_PERF=1`.

| Item | Before | After | Status |
| --- | --- | --- | --- |
| `/attendance/flags` p50 / p95 | 1164 / 2256 ms | 208 to 368 / 384 to 868 ms under load (memo, then batching: about 500 round trips to 10, 6758c58a) | In progress: the time is now inside `app.employee_shift_days`; a set-based version is next |
| `/attendance/overtime` p50 / p95 | 254 / 461 ms | 74 to 125 / 129 to 266 ms under load | In progress |
| Tax proofs, declarations, policies, policy settings (follow-up 3, 2c357d1e): each input read once per request | `/payroll/tax-proofs` 415, `/me/tax-proofs` 283, `/payroll/tax-declarations` 213, `/policies` 200, `/policy-settings` 94 ms p95 | 94, 58, 53, 33, 43 ms p95 on the test database without planner statistics; 75, 17, 23, 20, 23 ms with statistics | Done for four of the five; `/payroll/tax-proofs` is at the line |
| Reads still over 75 ms p95 on the test database without statistics | | `/payroll/reports/gratuity` 161, `/payroll/reports/salary-structure` 125, `/payroll/reports/tax-declarations` 118, `/reports/saved` 107, `/payroll/runs` 104, `/payroll/tax-proofs` 94, `/me/attendance/days` 82 ms. With statistics only gratuity (90) is over | Open: what is left is the row-security permission check, run once per row. Checking it once per statement needs every policy rewritten, which changes security code and so needs the owner's approval (measured on a scratch copy only; see the baseline, follow-up 3) |

## Progress log

- 2026-12-25: audit done (344 findings); motion system R1 started; attendance memo committed.
- 2026-12-25: the R1 to R6 shared foundations committed (87267594); the handbook database layer (00250) and its tests pass; the timesheet and the handbook API are in progress.
- 2026-12-25: shared foundations and the shell. The kit's metrics (pill, card, page container) and the shell are now the export's: page art, panels and gutters, the sidebar states, wordmark, account menu, palette, glass, shortcuts dialog and the system stage (2bc3506c, 576cea96). One motion feel: page entrance, sidebar glide, spring switch, eased hovers (a58fbedb). Busy buttons give focus back (3f745cfa); refetches show a sweep and mark the page busy (099c5d03); a dialog's problem no longer moves its fields (a59e90bd).
- 2026-12-25: features. The timesheet rebuilt to the export (9f230104, 323b4bb0). The HTML versioned handbook: database, API, PDF per version, reader, draft editor and publishing (5c20cce0, 902e93cf, c0260d3c). The payslip: API facts, PDF, the library and the slip (53262bac, 5fbfe2e9). Toasts in every module (d6f098e5, 04094b3a, cba054ec). Design conflicts recorded under IMP-074 (017bfe81).
- 2026-12-25: module audit rows are being closed by module (dashboards and reports; people, organisation and administration; time and projects; payroll; assets, help desk and announcements; onboarding, exits, appraisals and policies), and the slow reads by one backend pass.
