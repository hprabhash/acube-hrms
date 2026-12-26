# UX refinement: final report

**Date:** 2026-12-26. **Branch:** `security/threat-model`, local commits only (nothing pushed, merged or deployed). **Brief:** "Professional UX, design fidelity, interaction and performance refinement" (2026-12-25). **Record:** [UX_REFINEMENT_TRACKER.md](UX_REFINEMENT_TRACKER.md) holds every finding with its status and the commit that settled it. This report summarises it.

## In short

- The design audit compared all 134 app routes with the 49 pages of the design export and found 344 findings. Now 270 are Done, 63 Partial and 11 Gap. Each Partial or Gap row says in its Status cell what was built and what is left. In every case what is left is a decision, an API field, an export permission or a feature the product does not have (the "Left for the owner" table in the tracker).
- The shared foundations are done: one motion system with reduced motion, tabs with icons, one zero-layout-shift busy pattern, page header cards, the scrim and drawers, skeletons in their final shape, and toasts (D-68).
- The HTML handbook with versions and a PDF per version is done (D-66, D-67), and it is verified from end to end against the real API.
- Every one of the 147 measured reads is under the 75 ms p95 target on a quiet machine, in three runs. One read, `/attendance/flags`, has the smallest margin: it measured 63 to 195 ms on a loaded machine.
- Every check below was run on the final code and passes. The one check excluded is the TypeScript isolation step, which waits for owner decision D-69.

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
| Go suite (`-p 1`, unit and integration) | 72 packages pass at migration 255; after 00256 and the prefetch change, the affected packages (attendance, approvals, serve, perf, isolation) pass again |
| Database suite (up, down, up and concurrency) | All 268 tests pass at 256 |
| Web unit tests | 293 files, 2,488 tests pass |
| Type check, lint | `tsc` 0 errors; `pnpm lint` 3 of 3 tasks |
| Contract checks | Pass, except the TypeScript isolation step (D-69, open) |
| gofmt, go vet | Clean |
| Mock browser suite (desktop-light, mobile-light) | 476 pass, 14 skipped by their own viewport rules |
| Real-API journeys (desktop-light, mobile-dark) | All pass. 24 tests had failed on steps the refinement made out of date (outcomes that became toasts, renamed controls); the journeys were updated to follow the screens (96c484fb). The new HTML handbook journey passes (212cdf50) |
| Visual regression | 102 baselines compared, pass |
| Web vitals | All 12 pass: LCP at most 1.55 s, INP at most 152 ms, CLS at most 0.077 |

## Reviews

Codex is unavailable until 2027-01-11, so each review was done read-only by a separate reviewer agent with no part in the change. There were four reviews: backend, web, migration 00255 (row security) and migration 00256 (shift days). No Critical or High finding is open. Every finding and its outcome is in the tracker's "Independent reviews" table.

## Not verified

- The desktop-dark and tablet projects of the mock browser suite were not run on the final build. The visual regression covers them for 17 screens.
- Latency was measured on the small demo seed, in one process on one machine. Production data volumes, network time and production's statement cache are not represented.
- The PDF writer has no font that can draw "₹" or Indian scripts (UX-D-011). The handbook and payslip PDFs are verified with Latin text only.

## Decisions for the owner

These are listed in the tracker's "Owner decisions open" table, each with a recommended default:

1. D-69: TypeScript 5.9.3 for ESLint parsing in `packages/eslint-config`.
2. Migration 00255 (row security rewrite).
3. Migration 00256 (shift days rewrite).
4. Exports that need a new permission (D-08).
5. D-67: which chapters count as changed.
6. A help desk refusal that arrives after the reader has moved to the next ticket.
7. A day lost at a midnight clock change.

The remaining Partial and Gap audit rows depend on these decisions, or on features or API fields that do not exist yet. They are grouped in the tracker's "Left for the owner" table.
