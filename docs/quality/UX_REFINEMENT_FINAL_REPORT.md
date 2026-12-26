# UX refinement: final report

**Date:** 2026-12-26, updated 2026-12-27 after D-77. **Branch:** `security/threat-model`, local commits only (nothing pushed, merged or deployed). **Brief:** "Professional UX, design fidelity, interaction and performance refinement" (2026-12-25). **Record:** [UX_REFINEMENT_TRACKER.md](UX_REFINEMENT_TRACKER.md) holds every finding with its status and the commit that settled it. This report summarises it.

## In short

- The design audit compared all 134 app routes with the 49 pages of the design export and found 344 findings. Now 285 are Done, 52 Partial and 7 Gap (after D-77 on 2026-12-27). Each Partial or Gap row says in its Status cell what was built and what is left. In every case what is left is a decision, an API field, an export permission or a feature the product does not have (the "Left for the owner" table in the tracker).
- The shared foundations are done: one motion system with reduced motion, tabs with icons, one zero-layout-shift busy pattern, page header cards, the scrim and drawers, skeletons in their final shape, and toasts (D-68).
- The HTML handbook with versions and a PDF per version is done (D-66, D-67), and it is verified from end to end against the real API.
- Every one of the 147 measured reads is under the 75 ms p95 target on a quiet machine, in three runs. One read, `/attendance/flags`, has the smallest margin: it measured 63 to 195 ms on a loaded machine.
- Every check below was run on the final code and passes.

## What was done

| Phase of the brief | Outcome |
| --- | --- |
| 1 Audit | Six audit files under [audit/](audit/), 344 findings (67 High, 176 Medium, 96 Low) |
| 2 Design fidelity | Shell, dashboards, people, organisation, time, projects, payroll, workplace and handbook screens rebuilt to the export. Standing by area in the tracker; area 06 (motion, icons, busy states) is 53 of 53 Done |
| 3 Motion | One token scale in `app/motion.css`, reduced motion respected, no new library; see [MOTION_SYSTEM.md](MOTION_SYSTEM.md) |
| 4 Icons | Every link tab names an icon (checked by the type system); the line weight is 1.75 app-wide (Q-10); five sidebar icons are kept on purpose (Q-2) |
| 5 Busy states | One `Busy` that keeps the button's width, a double-submit guard in every form dialog, and loads that hold their final shape. On the dashboard, layout shift (CLS) went from 0.25 to 0.018 on a desktop and from 0.11 to 0.003 on a phone (Q-12) |
| 6 Performance | Read-latency harness, five rounds of work, and the reports in [performance/](performance/); see below |
| 7 UX and function audit by role | Findings were raised by role in the audit files and fixed with their screens; 14 more issues were found while working (Q-1 to Q-14) |
| 8 Visual and interaction tests | Visual regression: 17 screens in six projects (desktop, tablet and phone, each light and dark), 102 reviewed baselines. Web vitals for the main pages in three sizes. The mock browser suite and the real-API journeys |

## Performance

The harness sends each read 40 times through the full handler stack against the seeded demo database.

| | First measure (2026-12-25) | Final (2026-12-26, quiet machine) |
| --- | --- | --- |
| Reads over 75 ms at p95 | 16 of 145 | 0 of 147 (three runs) |
| Median of the p95s | 15.9 ms | 3.2 ms without planner statistics, 2.9 ms with them |
| `/attendance/flags` p50 / p95 / p99 | 1,164 / 2,256 / 2,332 ms | 34.5 / 38.6 / 40.2 ms |
| `/attendance/overtime` p50 / p95 | 254 / 461 ms | 19.3 / 31.9 ms |

Each step and its before and after numbers are in [BASELINE_2026-12-25.md](performance/BASELINE_2026-12-25.md) (follow-ups 1 to 5). Nothing is cached across requests, so no tenant, payroll, permission or financial data can be served stale or leak between tenants. The gains come from reading each input once per request, from set-based database functions (migrations 00254, 00255 and 00256), and from batching per employee.

There is a limit on how the 25 ms database target was checked. The harness times whole requests, not single queries. 144 of 147 requests finish in under 25 ms in total; the other three are `/attendance/flags`, `/reports/saved` and `/attendance/overtime`.

## Checks run on the final code

| Check | Result |
| --- | --- |
| Go suite (`-p 1`, unit and integration) | 72 of 72 packages pass at migration 260 (2026-12-27); after 00261 and the audit read change, the attendance, assets, access and activity packages pass again |
| Database suite (up, down, up and concurrency) | At 261: 271 of 272 tests passed in the full run; the one failure, test 267, had pinned counts over ranges around the real date, now fixed at 2026-12-26, and it passes alone with every expected value kept. The run first stopped on the local-only guard missing from the Down sections of 00259 to 00261, now added |
| Web unit tests | 300 files, 2,527 tests pass (2026-12-27) |
| Type check, lint | `tsc` 0 errors; `pnpm lint` 3 of 3 tasks |
| Contract checks | All pass, the TypeScript isolation step included (D-69 answered) |
| gofmt, go vet | Clean |
| Mock browser suite (desktop-light, mobile-light) | 476 pass, 14 skipped by their own viewport rules (2026-12-26). After D-77, the specs of the changed screens on a fresh build: 126 pass (access, attendance, team attendance, people overview, dashboard, employees, activity, leave, approval delegation, payroll setup, projects, assets) |
| Real-API journeys (desktop-light, mobile-dark) | All pass. 24 tests had failed on steps the refinement made out of date (outcomes that became toasts, renamed controls); the journeys were updated to follow the screens (96c484fb). The new HTML handbook journey passes (212cdf50) |
| Real-API journeys after D-77 | The 13 journeys of the screens D-77 touched (attendance, attendance flags, reports, shifts, access, custom roles, activity, leave, assets, projects, legal details, team away), desktop-light and mobile-dark: 26 pass. The assets journey had gone stale when the devices table was rebuilt (UX-E-106): it now picks the device's own link, not the row's "Open" link that carries the same name |
| Visual regression | 102 of 102 pass (2026-12-27). Six baselines (timesheet on tablet and phone, leave on phone) were retaken because the mock data is dated from the real day; each was reviewed and only the dated parts differ |
| Read latency, after D-77 | 147 reads, none over 75 ms at p95, median 7.0 ms ([LATENCY_2026-12-27-d77_no-statistics.md](performance/LATENCY_2026-12-27-d77_no-statistics.md)). The first run found `/audit-events` at 2,072 ms: the new subject lookup checked scope for every event before the limit; it now reads the page first and the readable employees once, 3.6 ms |
| Web vitals | All 12 pass: LCP at most 1.55 s, INP at most 152 ms, CLS at most 0.077 |

## Reviews

Codex is unavailable until 2027-01-11, so each review was done read-only by a separate reviewer agent with no part in the change. There were four reviews: backend, web, migration 00255 (row security) and migration 00256 (shift days). No Critical or High finding is open. Every finding and its outcome is in the tracker's "Independent reviews" table.

- D-75 list exports (3d836c81, 5101b906), reviewed read-only by a security reviewer agent (Codex unavailable until 2027-01-11): no authorization or tenant-isolation gap; the copied `app.record_export` body differs from 00207 only by the seven kinds. Low findings, kept and recorded: the directory and asset request exports read their list page by page in separate transactions, so an edit made during the export can repeat or drop a row (the permission is checked again when the file is kept); the loan export holds the active loans' schedules, as its contract says, not the pending requests; the CSV guard prefixes a negative number with an apostrophe, as in every export (no exported column is negative); the in-process page size of 100 is the list's maximum.

- D-77 figures (11 commits from bbb1d4f9 to f9faeda0), reviewed read-only by a security reviewer agent: no authorization or tenant-isolation gap. Fixed: the last sign-in scope check once a user, not once a session; today's work-from-home and leave split in one set-based definer that also leaves out people not employed on the day (00261, database test 271); the request insights on the first page only; no "balance after" for a request no longer pending. Kept and recorded: the audit subject's per-row check was acceptable to the reviewer but proved slow in the latency run and was made set-based; the profile's Documents count is not read while the tab itself is open (it shows after leaving it); the Retention cell is asked for by a branch-limited settings viewer and is refused (no cell); the leave balance year is the request's start year, as the leave policy year is undecided (UX-A-024); the asset quarter is the calendar quarter, as labelled.

## Not verified

- The desktop-dark and tablet projects of the mock browser suite were not run on the final build. The visual regression covers them for 17 screens.
- Latency was measured on the small demo seed, in one process on one machine. Production data volumes, network time and production's statement cache are not represented.
- The PDF writer has no font that can draw "₹" or Indian scripts (UX-D-011). The handbook and payslip PDFs are verified with Latin text only.

## Decisions for the owner

Two are open, recorded on 2026-12-27 with recommended defaults: D-78 (nine undecided rules behind audit rows) and D-79 (whether the new features and stored fields the design draws stay a backlog). Every audit row not Done waits for one of them or is a choice kept on purpose. The owner answered D-77 on 2026-12-27 (the figures the API did not serve, added read-only and test-first) and D-69 to D-76 on 2026-12-26 (the tracker's "Owner decisions taken" table), and each is built: 00255 and 00256 kept, the manual changed mark kept, a toast for a late help desk refusal (D-74), the seven list exports (D-75, migration 00258) and the day kept at a midnight clock change (D-76, migration 00257).

The remaining Partial and Gap audit rows depend on features or API fields that do not exist yet, or on rules nobody has decided. They are grouped in the tracker's "Left for the owner" table.
