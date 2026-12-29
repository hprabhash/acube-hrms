# UX refinement: final report

**Date:** 2026-12-28 (first written 2026-12-26; updated after D-77 and after D-78 to D-83).
**Branch:** `security/threat-model`. Commits are local only: nothing is pushed, merged or deployed.
**Brief:** "Professional UX, design fidelity, interaction and performance refinement" (2026-12-25).
**Record:** [UX_REFINEMENT_TRACKER.md](UX_REFINEMENT_TRACKER.md) holds every finding, its status and the commit that settled it. This report summarises it.

## In short

- **Audit.** The design audit compared all 134 app routes with the 49 pages of the design export and found 344 findings.
  - 335 are Done, 9 Partial and 0 Gap.
  - No owner decision is open.
  - Each Partial row's Status cell says what is drawn and why the rest is not. The reasons are a design choice kept on purpose, a figure no stored data or decided rule gives, or Indian-script names in PDFs (the "What is not drawn" table in the tracker).
- **Design features.** The features the design draws were built in this refinement (D-79 to D-82). Each has its requirement, API, database, permissions and tests.
- **Shared foundations.** These are done:
  - one motion system that respects reduced motion;
  - tabs with icons;
  - one zero-layout-shift busy pattern;
  - page header cards, the scrim and drawers;
  - skeletons in their final shape;
  - toasts (D-68).
- **Handbook.** The HTML handbook keeps versions, with a PDF per version (D-66, D-67). It is verified end to end against the real API.
- **PDFs.** Every PDF now embeds Inter (D-83) and prints "₹" (UX-D-011).
- **Latency.** All 159 measured reads are under the 75 ms p95 target (median 3.3 ms).
- **Web vitals.** Every measured page meets the targets in three sizes, with zero layout shift.
- **Checks.** Every check below was run on the final code. All pass.

## What was done

| Phase of the brief | Outcome |
| --- | --- |
| 1 Audit | Six audit files under [audit/](audit/), with 344 findings: 67 High, 176 Medium and 96 Low. |
| 2 Design fidelity | These screens were rebuilt to the export: the shell, dashboards, people, organisation, time, projects, payroll, workplace and handbook. The design's own features were added (D-79), for example on duty, early departures, profile strength, report requests and schedules, salary advance and Form 16. The tracker gives the standing by area. |
| 3 Motion | One token scale in `app/motion.css`. Reduced motion is respected and no new library was added. See [MOTION_SYSTEM.md](MOTION_SYSTEM.md). |
| 4 Icons | Every link tab names an icon, and the type system checks it. The line weight is 1.75 app-wide (Q-10). Five sidebar icons are kept on purpose (Q-2). |
| 5 Busy states | One `Busy` that keeps the button's width, a double-submit guard in every form dialog, and loads that hold their final shape. Dashboard layout shift (CLS) went from 0.25 to 0.000 on a desktop, 0.20 to 0.000 on a tablet and 0.11 to 0.000 on a phone (Q-12). |
| 6 Performance | A read-latency harness, five rounds of work, and the reports in [performance/](performance/). See below. |
| 7 UX and function audit by role | Findings were raised by role in the audit files and fixed with their screens. 14 more issues were found while working (Q-1 to Q-14). |
| 8 Visual and interaction tests | Visual regression covers 17 screens in six projects (desktop, tablet and phone, each light and dark), with 102 reviewed baselines. Web vitals cover the main pages in three sizes. The mock browser suite and the real-API journeys also run. |

## Performance

The harness sends each read 40 times through the full handler stack against the seeded demo database.

| | First measure (2026-12-25) | Final (2026-12-28, quiet machine) |
| --- | --- | --- |
| Reads over 75 ms at p95 | 16 of 145 | 0 of 159, both without and with planner statistics |
| Median of the p95s | 15.9 ms | 3.3 ms both without and with statistics |
| Worst p95 | 2,256 ms (`/attendance/flags`) | 49.5 ms (`/attendance/overtime`, without statistics); 51.8 ms (`/attendance/flags`, with them) |

Reports: [without statistics](performance/LATENCY_2026-12-28_no-statistics.md) and [with them](performance/LATENCY_2026-12-28_with-statistics.md). Each step, with its before and after numbers, is in [BASELINE_2026-12-25.md](performance/BASELINE_2026-12-25.md) (follow-ups 1 to 5).

Nothing is cached across requests. So no tenant, payroll, permission or financial data can be served stale or leak between tenants. The gains come from three things:
- reading each input once per request;
- set-based database functions (migrations 00254, 00255 and 00256);
- batching per employee.

**Web vitals** (`E2E_VITALS=1`, one worker as the check asks) cover the dashboard, directory, my holidays and team leave, each on desktop, tablet and phone:

| Metric | Range | Target |
| --- | --- | --- |
| LCP | 528 to 1,172 ms | 2,500 ms |
| INP | 24 to 88 ms | 200 ms |
| CLS | 0.000 everywhere | 0.1 |

Run with several workers at once, the dashboard's INP on a desktop varied from 120 to 232 ms because the workers share the CPU. Run alone, it is 64 to 104 ms.

**Limit on the 25 ms database target:** the harness times whole requests, not single queries.

## Checks run on the final code

| Check | Result |
| --- | --- |
| Go (unit and integration, `-p 1`) | 73 of 73 packages pass at migration 288. gofmt and go vet are clean, with the integration tag too. |
| Database suite | Passes at 288: 309 test files, plus the up, down and up round trip, the two-connection checks and concurrency. Query, sqlc (141 queries), audit action, permission code (78 codes, 33 sensitive) and Down guard checks pass. |
| Contract checks | All pass. |
| Web | Lint and type checks are clean. Unit tests pass in 343 files. |
| Mock browser suite (desktop-light, mobile-light) | 490 pass, and 14 are skipped by their own viewport rules. |
| Visual regression | 102 of 102 pass. 56 baselines were retaken after D-79 to D-83, each reviewed against the old one first (3911dd7a). After the last dashboard fix (42054de2), all 102 pass unchanged. |
| Real-API journeys | All 128 pass, in three batches on desktop and phone (b7de45e1). |
| Read latency | 159 reads, none over 75 ms at p95. |
| Web vitals | 12 of 12 pass (see above). |
| PDFs | A sample register, a payslip and the handbook were rendered with pdfium. MuPDF reads them with no warnings, and the embedded fonts are Inter Regular and Bold subsets. |

## Reviews

Codex is unavailable until 2027-01-11. So each review was done read-only by a separate reviewer agent that had no part in the change. No Critical or High finding is open. The tracker's "Independent reviews" table has every finding and its outcome.

- **Backend, web, migration 00255 and migration 00256** (2026-12-26). Fixed or recorded as listed in the tracker.
- **D-75 list exports and D-77 figures** (2026-12-26, 2026-12-27). No authorization or tenant-isolation gap. Lows fixed or recorded.
- **PDF font embedding** (c4f779cb). No High or Medium. Lows 1, 2 and 6 were fixed (98dac549): the head checksum, a post table and a stale comment. The other Lows were assessed and recorded.
- **Migrations 00276 to 00287** (the D-79 to D-82 features). No Critical or High. No leak of salary, tax or Aadhaar data.
  - Lows 1 and 7 were fixed in migration 00288 (6e9cc231). The attendance lock answers only for the caller's company, and the exit asset recovery guard reads the settlement FOR SHARE.
  - Lows 2 to 6 and 8 are recorded with reasons.

## Not verified

- After the last dashboard fix (42054de2), I reran these on that code: the dashboard unit tests, the dashboard and attendance journeys, visual regression and web vitals. The rest of the mock suite ran on the code just before it.
- The desktop-dark and tablet projects of the mock browser suite were not run. The visual regression covers them for 17 screens.
- Latency was measured on the small demo seed, in one process on one machine. It does not represent production data volumes, network time or production's statement cache.
- Indian-script names print as "?" in PDFs, because Inter has no glyphs for them (D-83: a later font).

## Before production

These are outside this refinement and need the owner:
- approval of the provisional statutory values;
- the privacy text;
- acceptance testing;
- authorization to push, merge and deploy.
